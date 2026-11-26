import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDocAction } from "@/app/actions";
import { createReorderDraftAction } from "@/app/automation-actions";
import { assignDeliveriesAction, completeDeliveryAction } from "@/app/delivery-actions";
import { authDb, db, setTenantOverride } from "@/db";
import { deliveries, distributors, purchaseOrders, suppliers } from "@/db/schema";
import { latestActivity } from "@/server/activity";
import { cashCheck, cashSummary, GRACE_HOURS, raiseCashAlerts } from "@/server/cash-check";
import { myStop, myStops } from "@/server/delivery";
import { reorderSuggestions, suggestFor } from "@/server/reorder";
import { createReceipt, submitReceipt } from "@/server/selling";
import { closeDb, makeUser, resetDb, seedBasics, tokenFor } from "./helpers";

const jar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (jar.token && n === "dms_session" ? { name: n, value: jar.token } : undefined), set() {}, delete() {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

type Seed = Awaited<ReturnType<typeof seedBasics>>;
let s: Seed;
let tenantId: number;
let admin: string;
let joe: string;
let joeId: number;

const as = (t: string) => void (jar.token = t);
const ok = <T extends { ok: boolean }>(r: T) => {
  expect(r).toMatchObject({ ok: true });
  return r;
};

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
  const [d] = await authDb.select().from(distributors);
  tenantId = d.id;
  admin = await tokenFor((await makeUser(d.id)).id);
  const j = await makeUser(d.id, { role: "delivery", name: "Joe Driver" });
  joeId = j.id;
  joe = await tokenFor(joeId);
  as(admin);
  setTenantOverride(null);
});
afterAll(closeDb);

/** Goods in from the supplier (this is also how the reorder learns who sells the item). */
async function receive(qty: number) {
  as(admin);
  ok(
    await createDocAction(
      "grn",
      { supplierId: String(s.supplier.id), warehouseId: String(s.godown.id), lines: [{ itemId: String(s.tea.id), qty, rate: "900" }] },
      true,
    ),
  );
}

async function sell(qty: number, rate = "1000") {
  as(admin);
  const r = await createDocAction(
    "sales_invoice",
    { customerId: String(s.shop.id), salespersonId: String(s.ali.id), warehouseId: String(s.godown.id), soId: null, paidNow: 0, lines: [{ soLineId: null, itemId: String(s.tea.id), qty, rate }] },
    true,
  );
  expect(r.ok).toBe(true);
  return r.ok ? r.id! : 0;
}

// ───────────────────────── smart reorder ─────────────────────────

describe("smart reorder maths", () => {
  const base = { sold: 300, stock: 50, onOrder: 0, inDraft: 0, reorderLevel: 0, pcsPerCarton: 12, leadDays: 3 };
  const set = { windowDays: 30, coverDays: 14 };

  it("orders when stock will not last delivery + safety days, enough for the cover days, in whole cartons", () => {
    // 10 a day; order point 10 × (3 + 3) = 60; target 10 × (3 + 14) = 170; 170 − 50 = 120 = 10 cartons.
    expect(suggestFor(base, set)).toMatchObject({ perDay: 10, orderPoint: 60, target: 170, qty: 120, urgency: "low", daysLeft: 5 });
  });

  it("rounds up to whole cartons and flags items that run out before the truck arrives", () => {
    const r = suggestFor({ ...base, stock: 25 }, set)!;
    expect(r.qty).toBe(156); // 145 → 13 cartons
    expect(r.urgency).toBe("before_arrival"); // 2.5 days left, delivery takes 3
    expect(suggestFor({ ...base, stock: 0 }, set)!.urgency).toBe("out");
  });

  it("counts what is already ordered (confirmed or draft) so nothing is ordered twice", () => {
    expect(suggestFor({ ...base, stock: 20, onOrder: 50 }, set)).toBeNull();
    expect(suggestFor({ ...base, stock: 20, inDraft: 50 }, set)).toBeNull();
    expect(suggestFor({ ...base, stock: 100 }, set)).toBeNull();
  });

  it("uses the reorder level for slow items and ignores items that neither sell nor have a level", () => {
    expect(suggestFor({ ...base, sold: 0, stock: 5, reorderLevel: 10, pcsPerCarton: 1 }, set)).toMatchObject({ qty: 15, daysLeft: null });
    expect(suggestFor({ ...base, sold: 0, stock: 0, reorderLevel: 0 }, set)).toBeNull();
  });
});

describe("smart reorder on real data", () => {
  it("suggests the fast seller from its last supplier, makes a draft PO, then stops suggesting it", async () => {
    await receive(240);
    await sell(230, "100"); // ~7.7 a day over 30 days, 10 left
    as(admin);
    await db.update(suppliers).set({ leadDays: 3 }).where(eq(suppliers.id, s.supplier.id));

    const r = await reorderSuggestions({ windowDays: 30, coverDays: 14 });
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]).toMatchObject({ supplierId: s.supplier.id, supplier: "ABC Foods", leadDays: 3 });
    const [line] = r.groups[0].lines;
    expect(line).toMatchObject({ itemId: s.tea.id, stock: 10, sold: 230, rate: 900, urgency: "before_arrival" });
    expect(line.qty % 12).toBe(0);
    expect(line.qty).toBe(132); // target ceil(7.67 × 17) = 131 − 10 = 121 → 11 cartons

    const res = ok(await createReorderDraftAction({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: line.qty, rate: line.rate }] }));
    const [po] = await db.select().from(purchaseOrders);
    expect(po).toMatchObject({ id: res.id, status: "draft", supplierId: s.supplier.id, total: "118800.00" });
    expect((await reorderSuggestions({ windowDays: 30, coverDays: 14 })).count).toBe(0);
    expect((await latestActivity(1)).items[0]).toMatchObject({ action: "created", entityKind: "purchase_order", note: "Made by Smart reorder" });
  });

  it("puts never-bought items under 'No supplier yet' and refuses an empty draft", async () => {
    as(admin);
    await db.execute(sql`UPDATE items SET reorder_level = 8 WHERE id = ${s.oil.id}`);
    const r = await reorderSuggestions();
    expect(r.groups.map((g) => g.supplier)).toEqual(["No supplier yet"]);
    expect(r.groups[0].lines[0]).toMatchObject({ itemId: s.oil.id, urgency: "out", qty: 16 });
    expect(await createReorderDraftAction({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.oil.id, qty: 0, rate: 1 }] })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/quantity/i),
    });
  });

  it("is admin only", async () => {
    as(joe);
    expect(await createReorderDraftAction({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 12, rate: 900 }] })).toMatchObject({ ok: false });
  });
});

// ───────────────────────── delivery-man cash check ─────────────────────────

/** Joe delivers an invoice and takes `paid` at the shop. Returns the invoice id. */
async function joeCollects(paid: number) {
  await receive(24);
  const inv = await sell(12);
  as(admin);
  ok(await assignDeliveriesAction({ invoiceIds: [inv], userId: joeId }));
  as(joe);
  const stop = (await myStops(joeId)).open[0];
  const [l] = (await myStop(joeId, stop.id))!.lines;
  ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 12 }], paid: String(paid), method: "cash" }));
  as(admin);
  return inv;
}

const ageDelivery = (hours: number) => db.update(deliveries).set({ completedAt: sql`now() - make_interval(hours => ${hours})` });

describe("delivery-man cash check", () => {
  it("shows money still with the delivery man until the office books it", async () => {
    const inv = await joeCollects(5000);
    let c = await cashCheck(tenantId, "today");
    expect(c.totals).toMatchObject({ collected: 5000, received: 0, pending: 5000, late: 0 });
    expect(c.men[0]).toMatchObject({ id: joeId, name: "Joe Driver", pending: 5000, late: 0 });
    expect(c.men[0].stops[0]).toMatchObject({ invoiceId: inv, customer: "Bilal Store", collected: 5000, pending: 5000, late: false, payMethod: "cash" });

    // Part handed in, then the rest.
    const rc = await createReceipt({ customerId: s.shop.id, amount: 3000, method: "cash", allocations: [{ invoiceId: inv, amount: 3000 }] });
    await submitReceipt(rc.id);
    c = await cashCheck(tenantId, "today");
    expect(c.totals).toMatchObject({ collected: 5000, received: 3000, pending: 2000 });

    const rc2 = await createReceipt({ customerId: s.shop.id, amount: 2000, method: "cash", allocations: [{ invoiceId: inv, amount: 2000 }] });
    await submitReceipt(rc2.id);
    c = await cashCheck(tenantId, "today");
    expect(c.totals).toMatchObject({ collected: 5000, received: 5000, pending: 0 });
    expect(c.men[0].stops).toEqual([]);
    expect(await cashSummary()).toMatchObject({ pending: 0, late: 0 });
  });

  it(`turns late after ${GRACE_HOURS} hours and alerts the admin exactly once`, async () => {
    await joeCollects(5000);
    await ageDelivery(GRACE_HOURS - 1);
    expect(await raiseCashAlerts(tenantId)).toBe(0);
    expect((await cashSummary()).late).toBe(0);

    await ageDelivery(GRACE_HOURS + 1);
    expect(await cashSummary()).toMatchObject({ pending: 5000, late: 1, lateAmount: 5000 });
    expect(await raiseCashAlerts(tenantId)).toBe(1);
    expect(await raiseCashAlerts(tenantId)).toBe(0); // no repeat
    expect((await latestActivity(1)).items[0]).toMatchObject({ action: "cash_pending", actor: "Joe Driver", entityKind: "delivery", party: "Bilal Store", amount: 5000 });

    // Yesterday's money still shows under "today" as pending, but not as collected today.
    await ageDelivery(30);
    const c = await cashCheck(tenantId, "today");
    expect(c.totals).toMatchObject({ collected: 0, pending: 5000, late: 1 });
  });

  it("ignores deliveries where no money was taken", async () => {
    await joeCollects(0);
    expect((await cashCheck(tenantId, "today")).men).toEqual([]);
    expect(await cashSummary()).toMatchObject({ pending: 0 });
  });
});
