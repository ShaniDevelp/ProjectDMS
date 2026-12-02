import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDocAction } from "@/app/actions";
import { assignDeliveriesAction, completeDeliveryAction, markInvoiceDeliveredAction, startRouteAction, unassignDeliveryAction } from "@/app/delivery-actions";
import { authDb, db, setTenantOverride } from "@/db";
import { deliveries, distributors, receipts, salesInvoices, salesReturns, soLines } from "@/db/schema";
import { deliveryMayVisit } from "@/lib/roles";
import { markMineRead, myNotifications } from "@/server/notify";
import { latestActivity } from "@/server/activity";
import { adminDeliveryData, board, myStop, myStops, readyInvoices, readyOrders } from "@/server/delivery";
import { listDocs, prefill } from "@/server/queries";
import { createReceipt, createSalesOrder, invoiceOutstanding, submitReceipt, submitSalesOrder } from "@/server/selling";
import { closeDb, makeUser, resetDb, seedBasics, tokenFor } from "./helpers";

const jar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (jar.token && n === "dms_session" ? { name: n, value: jar.token } : undefined), set() {}, delete() {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));

type Seed = Awaited<ReturnType<typeof seedBasics>>;
let s: Seed;
let tenantId: number;
let admin: string;
let joe: string; // delivery man
let sam: string; // another delivery man
let joeId: number;
let samId: number;
let soId: number;

const as = (t: string) => void (jar.token = t);
const ok = <T extends { ok: boolean }>(r: T) => {
  expect(r).toMatchObject({ ok: true });
  return r;
};

/** An order booked in the field (salesperson): confirmed but not invoiced, so it can go out as an "order" stop. */
async function bookOrder(qty = 12) {
  as(admin);
  const so = await createSalesOrder({ customerId: s.shop.id, salespersonId: s.ali.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty, rate: 1000 }] });
  await submitSalesOrder(so.id);
  return so.id;
}

/** Hand `so` to Joe and return his stop. */
async function giveJoe(so: number) {
  as(admin);
  ok(await assignDeliveriesAction({ soIds: [so], userId: joeId }));
  as(joe);
  return (await myStops(joeId)).open[0];
}

async function lineIds(stopId: number) {
  as(joe);
  return (await myStop(joeId, stopId))!.lines;
}

const stock = async () => {
  as(admin);
  const r = await db.execute<{ q: string }>(`SELECT coalesce(sum(qty), 0) AS q FROM stock_balances WHERE item_id = ${s.tea.id}` as never);
  return Number(r.rows[0].q);
};

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
  const [d] = await authDb.select().from(distributors);
  tenantId = d.id;
  admin = await tokenFor((await makeUser(d.id)).id);
  const j = await makeUser(d.id, { role: "delivery", name: "Joe Driver" });
  const sm = await makeUser(d.id, { role: "delivery", name: "Sam Driver" });
  joeId = j.id;
  samId = sm.id;
  joe = await tokenFor(joeId);
  sam = await tokenFor(samId);
  as(admin);
  setTenantOverride(null);
  // 24 pcs of tea in the godown.
  ok(
    await createDocAction(
      "stock_adjustment",
      { date: "2026-11-01", warehouseId: String(s.godown.id), reason: "opening", lines: [{ itemId: String(s.tea.id), qtyChange: 24, rate: "900", batchNo: null, expiryDate: null }] },
      true,
    ),
  );
  soId = await bookOrder(12);
});
afterAll(closeDb);

describe("handing out and delivering", () => {
  it("delivers in full with part payment: invoice, receipt, stock and the shop's balance follow", async () => {
    const stop = await giveJoe(soId);
    expect(stop.customer).toBe("Bilal Store");
    ok(await startRouteAction());

    const lines = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: lines[0].id, qty: 12 }], paid: "5000", method: "cash" }));

    const [inv] = await db.select().from(salesInvoices);
    expect(inv.status).toBe("submitted");
    expect(Number(inv.total)).toBe(12000);
    expect(inv.soId).toBe(soId);
    const [rc] = await db.select().from(receipts);
    expect(Number(rc.amount)).toBe(5000);
    const [dl] = await db.select().from(deliveries);
    expect(dl).toMatchObject({ status: "delivered", invoiceId: inv.id });
    expect(Number(dl.collected)).toBe(5000);
    expect((await db.select().from(soLines))[0].invoicedQty).toBe(12);
    expect(await stock()).toBe(12);

    const feed = await latestActivity(5);
    expect(feed.items[0]).toMatchObject({ actor: "Joe Driver", entityKind: "sales_invoice", action: "delivered" });
    expect(feed.items[0].note).toMatch(/Delivered in full.*collected Rs 5,000/);
    expect(inv.deliveredAt).not.toBeNull(); // the invoice made on delivery is already delivered
  });

  it("partly delivered: only what arrived is billed, the rest stays open and can go out again", async () => {
    const stop = await giveJoe(soId);
    const lines = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: lines[0].id, qty: 8, reason: "damaged" }], paid: 0 }));

    const [inv] = await db.select().from(salesInvoices);
    expect(Number(inv.total)).toBe(8000);
    const [dl] = await db.select().from(deliveries);
    expect(dl.status).toBe("partial");
    expect(dl.note).toMatch(/Damaged/);
    expect(await stock()).toBe(16);

    as(admin);
    const ready = await readyOrders();
    expect(ready.map((o) => o.id)).toEqual([soId]);
    expect(ready[0].amount).toBe(4000);
    ok(await assignDeliveriesAction({ soIds: [soId], userId: samId }));
  });

  it("nothing delivered: no invoice, no stock move, the order stays open, the admin is told why", async () => {
    const stop = await giveJoe(soId);
    const lines = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: lines[0].id, qty: 0, reason: "closed" }], paid: 0 }));

    expect(await db.select().from(salesInvoices)).toHaveLength(0);
    expect((await db.select().from(deliveries))[0].status).toBe("failed");
    expect(await stock()).toBe(24);
    as(admin);
    expect((await readyOrders()).map((o) => o.id)).toEqual([soId]);
    const feed = await latestActivity(5);
    expect(feed.items[0]).toMatchObject({ actor: "Joe Driver", entityKind: "sales_order", action: "failed" });
    expect(feed.items[0].note).toMatch(/Shop was closed/);
  });

  it("rejects bad reports and leaves nothing behind, so a corrected report still works", async () => {
    const stop = await giveJoe(soId);
    const [l] = await lineIds(stop.id);
    const bad = async (body: Record<string, unknown>, msg: RegExp) => {
      const r = await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 12 }], ...body });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error).toMatch(msg);
    };
    await bad({ lines: [{ lineId: l.id, qty: 5 }] }, /Say why/); // short, no reason
    await bad({ lines: [{ lineId: l.id, qty: 13 }] }, /more than 12/); // more than ordered
    await bad({ paid: "99999" }, /can.t be more than the bill/); // more money than the bill
    await bad({ lines: [{ lineId: l.id, qty: 0, reason: "refused" }], paid: "100" }, /no money/i); // money for nothing
    await bad({ lines: [{ lineId: 999999, qty: 12 }] }, /every item/);

    expect(await db.select().from(salesInvoices)).toHaveLength(0);
    expect((await db.select().from(deliveries))[0]).toMatchObject({ status: "assigned", finishingAt: null });
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 12 }], paid: "12000" }));
    expect(Number((await db.select().from(receipts))[0].amount)).toBe(12000);
  });

  it("a stop can only be finished once, even when two taps arrive together", async () => {
    const stop = await giveJoe(soId);
    const [l] = await lineIds(stop.id);
    const body = { lines: [{ lineId: l.id, qty: 12 }], paid: 0 };
    const results = await Promise.all([completeDeliveryAction(stop.id, body), completeDeliveryAction(stop.id, body)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await db.select().from(salesInvoices)).toHaveLength(1);
    const again = await completeDeliveryAction(stop.id, body);
    expect(!again.ok && again.error).toMatch(/already finished/);
  });

  it("a failed confirm (not enough stock) leaves no invoice and the stop stays open", async () => {
    const so2 = await bookOrder(20); // 12 + 20 booked, only 24 in stock
    as(admin);
    ok(await assignDeliveriesAction({ soIds: [soId, so2], userId: joeId }));
    as(joe);
    const [a, b] = (await myStops(joeId)).open;
    ok(await completeDeliveryAction(a.id, { lines: [{ lineId: (await lineIds(a.id))[0].id, qty: 12 }], paid: 0 }));
    const lb = await lineIds(b.id);
    const r = await completeDeliveryAction(b.id, { lines: [{ lineId: lb[0].id, qty: 20 }], paid: 0 });
    expect(r.ok).toBe(false);
    expect(await db.select().from(salesInvoices)).toHaveLength(1);
    expect((await db.select().from(deliveries).where(eq(deliveries.id, b.id)))[0]).toMatchObject({ status: "assigned", finishingAt: null });
  });
});

describe("who may do what", () => {
  it("another delivery man cannot see or finish someone else's stop", async () => {
    const stop = await giveJoe(soId);
    const [l] = await lineIds(stop.id);
    expect(await myStop(samId, stop.id)).toBeNull();
    as(sam);
    expect((await myStops(samId)).open).toHaveLength(0);
    const r = await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 12 }], paid: 0 });
    expect(r).toEqual({ ok: false, error: "Delivery not found" });
    expect(await db.select().from(salesInvoices)).toHaveLength(0);
  });

  it("only the admin hands out and takes back; only a delivery man delivers", async () => {
    const stop = await giveJoe(soId);
    const [l] = await lineIds(stop.id);
    const denied = { ok: false, error: "You are not allowed to do that" };
    as(joe);
    expect(await assignDeliveriesAction({ soIds: [soId], userId: samId })).toEqual(denied);
    expect(await unassignDeliveryAction(stop.id)).toEqual(denied);
    as(admin);
    expect(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 12 }], paid: 0 })).toEqual(denied);
    expect(await startRouteAction()).toEqual(denied);
    as("nope");
    expect(await startRouteAction()).toEqual({ ok: false, error: "Please sign in" });
  });

  it("only real, active delivery men of this distributor can be given stops", async () => {
    as(admin);
    const rep = await makeUser(tenantId, { role: "salesperson", name: "Rep", salespersonId: s.ali.id });
    expect((await assignDeliveriesAction({ soIds: [soId], userId: rep.id })).ok).toBe(false);
    const off = await makeUser(tenantId, { role: "delivery", name: "Off", status: "disabled" });
    expect((await assignDeliveriesAction({ soIds: [soId], userId: off.id })).ok).toBe(false);
    const other = await authDb.insert(distributors).values({ name: "Other Co" }).returning();
    const stranger = await makeUser(other[0].id, { role: "delivery", name: "Stranger" });
    expect((await assignDeliveriesAction({ soIds: [soId], userId: stranger.id })).ok).toBe(false);
    expect(await db.select().from(deliveries)).toHaveLength(0);
  });

  it("an order can be with one delivery man at a time; taking it back frees it", async () => {
    const stop = await giveJoe(soId);
    as(admin);
    const twice = await assignDeliveriesAction({ soIds: [soId], userId: samId });
    expect(!twice.ok && twice.error).toMatch(/already with a delivery man/);
    expect((await readyOrders()).map((o) => o.id)).not.toContain(soId);

    ok(await unassignDeliveryAction(stop.id));
    expect((await readyOrders()).map((o) => o.id)).toContain(soId);
    ok(await assignDeliveriesAction({ soIds: [soId], userId: samId, warehouseId: s.van.id }));
    expect((await db.select().from(deliveries).where(and(eq(deliveries.assignedTo, samId), eq(deliveries.status, "assigned"))))[0].warehouseId).toBe(s.van.id);
  });

  it("a finished stop cannot be taken back", async () => {
    const stop = await giveJoe(soId);
    const [l] = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 12 }], paid: 0 }));
    as(admin);
    const r = await unassignDeliveryAction(stop.id);
    expect(!r.ok && r.error).toMatch(/no longer be taken back/);
  });
});

describe("live board", () => {
  it("shows each delivery man's state moving from not started to on route to finished, with the money", async () => {
    const stop = await giveJoe(soId);
    const so2 = await bookOrder(6);
    as(admin);
    ok(await assignDeliveriesAction({ soIds: [so2], userId: joeId }));

    const state = async (id: number) => (await board(tenantId)).men.find((m) => m.id === id)!;
    as(admin);
    expect(await state(joeId)).toMatchObject({ state: "waiting", toGo: 2, done: 0 });
    expect(await state(samId)).toMatchObject({ state: "idle", toGo: 0 });

    as(joe);
    ok(await startRouteAction());
    as(admin);
    expect(await state(joeId)).toMatchObject({ state: "on_route", out: 2, toGo: 2 });

    const [l] = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 12 }], paid: "3000" }));
    as(admin);
    expect(await state(joeId)).toMatchObject({ state: "on_route", toGo: 1, done: 1, collected: 3000 });

    const [stop2] = (await myStops(joeId)).open;
    const [l2] = await lineIds(stop2.id);
    ok(await completeDeliveryAction(stop2.id, { lines: [{ lineId: l2.id, qty: 6 }], paid: "6000" }));
    as(admin);
    const joeNow = await state(joeId);
    expect(joeNow).toMatchObject({ state: "done", toGo: 0, done: 2, collected: 9000 });
    expect(joeNow.lastAt).toBeTruthy();

    const live = await adminDeliveryData({ distributorId: tenantId });
    expect(live.rows.map((r) => r.status).sort()).toEqual(["delivered", "delivered"]);
    expect(live.deliveryMen.map((m) => m.name)).toEqual(["Joe Driver", "Sam Driver"]);
  });
});

describe("where a delivery man may go", () => {
  it("only the delivery screens and the account page", () => {
    for (const p of ["/delivery", "/delivery/3", "/account"]) expect(deliveryMayVisit(p)).toBe(true);
    for (const p of ["/", "/rep", "/docs/sales_invoice", "/deliveries", "/team", "/deliveryx", "/api/deliveries/live"]) expect(deliveryMayVisit(p)).toBe(false);
  });
});

// ───────────────────────── invoices that exist, goods not delivered yet ─────────────────────────

/** The admin makes the invoice first (stock leaves now); delivery comes after. */
async function makeInvoice(qty = 12) {
  as(admin);
  const r = await createDocAction(
    "sales_invoice",
    {
      customerId: String(s.shop.id),
      salespersonId: String(s.ali.id),
      warehouseId: String(s.godown.id),
      soId: null,
      paidNow: 0,
      lines: [{ soLineId: null, itemId: String(s.tea.id), qty, rate: "1000" }],
    },
    true,
  );
  expect(r.ok).toBe(true);
  return r.ok ? r.id! : 0;
}

async function giveInvoice(invId: number, man = joeId, tok = joe) {
  as(admin);
  ok(await assignDeliveriesAction({ invoiceIds: [invId], userId: man }));
  as(tok);
  const open = (await myStops(man)).open;
  return open[open.length - 1];
}

describe("invoices waiting for delivery", () => {
  it("a new invoice shows as waiting; marking it delivered (counter sale) removes it; old data is not flagged", async () => {
    const inv = await makeInvoice();
    as(admin);
    expect((await readyInvoices()).map((i) => i.id)).toEqual([inv]);
    expect((await readyInvoices())[0]).toMatchObject({ customer: "Bilal Store", amount: 12000, open: 12000 });

    ok(await markInvoiceDeliveredAction(inv));
    expect(await readyInvoices()).toEqual([]);
    expect(await markInvoiceDeliveredAction(inv)).toMatchObject({ ok: false });
    expect((await latestActivity(3)).items[0]).toMatchObject({ action: "delivered", entityKind: "sales_invoice" });
  });

  it("delivers in full; the money he took is noted but the invoice stays unpaid until the admin books the receipt", async () => {
    const inv = await makeInvoice();
    const stop = await giveInvoice(inv);
    expect(stop).toMatchObject({ kind: "invoice", invoiceNo: expect.stringMatching(/^SI-/), customer: "Bilal Store" });
    as(admin);
    expect(await readyInvoices()).toEqual([]);

    as(joe);
    const detail = (await myStop(joeId, stop.id))!;
    expect(detail.balance).toBe(12000);
    const [l] = detail.lines;
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 12 }], paid: "5000", method: "bank", reference: "TXN1" }));

    expect(await db.select().from(salesInvoices)).toHaveLength(1);
    expect(await db.select().from(receipts)).toHaveLength(0); // no receipt yet
    expect(await invoiceOutstanding(inv)).toBe(12000); // paid status unchanged
    const listed = async () => {
      as(admin);
      return (await listDocs("sales_invoice")).find((x) => x.id === inv)!;
    };
    expect(await listed()).toMatchObject({ toReceive: 5000, collectedBy: "Joe Driver", badge: { label: "Pending" }, delivery: { state: "delivered" } });
    expect((await board(tenantId)).rows[0]).toMatchObject({ collected: 5000, toReceive: 5000, payMethod: "bank" });
    expect((await prefill("receipt", inv))?.header).toMatchObject({ amount: 12000, collected: 5000, method: "bank", reference: "TXN1" });

    // The admin books it: now the invoice moves, and "to receive" clears.
    as(admin);
    const rc = await createReceipt({ customerId: (await db.select().from(salesInvoices))[0].customerId, amount: 5000, method: "bank", reference: "TXN1", allocations: [{ invoiceId: inv, amount: 5000 }] });
    await submitReceipt(rc.id);
    expect(await invoiceOutstanding(inv)).toBe(7000);
    expect(await listed()).toMatchObject({ toReceive: 0, badge: { label: "Partly Paid" } });
    expect((await db.select().from(salesInvoices))[0].deliveredAt).not.toBeNull();
    expect(await db.select().from(salesReturns)).toHaveLength(0);
    expect(await stock()).toBe(12); // left when the invoice was made, not again now
    expect((await db.select().from(deliveries))[0]).toMatchObject({ status: "delivered", kind: "invoice", invoiceId: inv });
    expect((await latestActivity(1)).items[0].note).toMatch(/Delivered in full.*collected Rs 5,000/);
  });

  it("goods that came back are returned: good ones to stock, damaged ones only credited; the shop owes less", async () => {
    const inv = await makeInvoice();
    const stop = await giveInvoice(inv);
    const [l] = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 8, reason: "refused" }], paid: "3000" }));

    const [ret] = await db.select().from(salesReturns);
    expect(ret).toMatchObject({ status: "submitted", invoiceId: inv });
    expect(Number(ret.total)).toBe(4000);
    expect(await stock()).toBe(16); // 4 good pcs back (12 left + 4)
    expect(await invoiceOutstanding(inv)).toBe(8000); // 12000 - 4000 returned; the 3000 he took is not booked yet
    expect((await db.select().from(deliveries))[0].status).toBe("partial");
    expect((await latestActivity(1)).items[0].note).toMatch(/Partly delivered.*collected Rs 3,000.*returned Rs 4,000/);
  });

  it("damaged goods are credited but do not go back into stock", async () => {
    const inv = await makeInvoice();
    const stop = await giveInvoice(inv);
    const [l] = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 10, reason: "damaged" }], paid: 0 }));
    expect(await stock()).toBe(12);
    expect(await invoiceOutstanding(inv)).toBe(10000);
  });

  it("taking more money than the shop owes fails and leaves nothing behind", async () => {
    const inv = await makeInvoice();
    const stop = await giveInvoice(inv);
    const [l] = await lineIds(stop.id);
    // 4 pcs come back (credit 4000), so only 8000 is owed: 9000 is too much.
    const r = await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 8, reason: "refused" }], paid: "9000" });
    expect(!r.ok && r.error).toMatch(/more than the shop owes/);
    expect(await db.select().from(receipts)).toHaveLength(0);
    expect((await db.select().from(salesReturns)).filter((x) => x.status === "submitted")).toHaveLength(0);
    expect(await invoiceOutstanding(inv)).toBe(12000);
    expect(await stock()).toBe(12);
    expect((await db.select().from(deliveries))[0]).toMatchObject({ status: "assigned", finishingAt: null });
    as(joe);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 8, reason: "refused" }], paid: "8000" }));
    expect(await invoiceOutstanding(inv)).toBe(8000); // only the return is booked
  });

  it("nothing delivered: the invoice is left as it is, still waiting, and the admin is told", async () => {
    const inv = await makeInvoice();
    const stop = await giveInvoice(inv);
    const [l] = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 0, reason: "closed" }], paid: 0 }));
    expect(await db.select().from(salesReturns)).toHaveLength(0);
    expect(await invoiceOutstanding(inv)).toBe(12000);
    expect((await db.select().from(deliveries))[0].status).toBe("failed");
    as(admin);
    expect((await readyInvoices()).map((i) => i.id)).toEqual([inv]); // can be sent out again
    expect((await latestActivity(1)).items[0]).toMatchObject({ action: "failed", entityKind: "sales_invoice" });
    ok(await assignDeliveriesAction({ invoiceIds: [inv], userId: samId }));
  });

  it("only submitted, undelivered invoices can be assigned; orders and invoices can go together", async () => {
    const inv = await makeInvoice();
    as(admin);
    ok(await markInvoiceDeliveredAction(inv));
    const done = await assignDeliveriesAction({ invoiceIds: [inv], userId: joeId });
    expect(!done.ok && done.error).toMatch(/already delivered/);

    const inv2 = await makeInvoice(6);
    as(admin);
    ok(await assignDeliveriesAction({ invoiceIds: [inv2], soIds: [soId], userId: joeId }));
    as(joe);
    expect((await myStops(joeId)).open.map((x) => x.kind).sort()).toEqual(["invoice", "order"]);
    expect((await readyInvoices()).length + (await readyOrders()).length).toBe(0);
  });
});

// ───────────────────────── notifications ─────────────────────────

describe("notifications", () => {
  it("the delivery man is told when work is assigned, and only he is", async () => {
    await giveJoe(soId);
    as(joe);
    const mine = await myNotifications(joeId);
    expect(mine.unread).toBe(1);
    expect(mine.items[0]).toMatchObject({ title: "New delivery: Bilal Store", read: false, href: expect.stringMatching(/^\/delivery\/\d+$/) });
    expect(mine.items[0].body).toMatch(/SO-.*Rs 12,000/);
    as(sam);
    expect((await myNotifications(samId)).items).toHaveLength(0);
    // Nobody can read someone else's by id: each query is pinned to the caller.
    as(joe);
    await markMineRead(samId);
    expect((await myNotifications(joeId)).unread).toBe(1);
  });

  it("several assigned at once are one summary notification; marking read clears the count", async () => {
    const inv = await makeInvoice(6);
    as(admin);
    ok(await assignDeliveriesAction({ invoiceIds: [inv], soIds: [soId], userId: joeId }));
    as(joe);
    const mine = await myNotifications(joeId);
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]).toMatchObject({ title: "2 new deliveries", href: "/delivery" });
    await markMineRead(joeId);
    expect((await myNotifications(joeId)).unread).toBe(0);
  });

  it("taking a stop back tells the delivery man", async () => {
    const stop = await giveJoe(soId);
    as(admin);
    ok(await unassignDeliveryAction(stop.id));
    as(joe);
    const mine = await myNotifications(joeId);
    expect(mine.items[0].title).toBe("Delivery removed: Bilal Store");
    expect(mine.unread).toBe(2);
  });

  it("everything the delivery man does lands in the admin's feed", async () => {
    const stop = await giveJoe(soId);
    as(joe);
    ok(await startRouteAction());
    const [l] = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 12 }], paid: "12000" }));
    as(admin);
    const feed = (await latestActivity(10)).items.filter((i) => i.entityKind === "delivery" || i.action === "delivered");
    expect(feed.map((i) => [i.actor, i.action]).reverse()).toEqual([
      ["Test User", "assigned"],
      ["Joe Driver", "started"],
      ["Joe Driver", "delivered"],
    ]);
    expect(feed.find((i) => i.action === "started")?.note).toMatch(/Bilal Store/);
    expect(feed.find((i) => i.action === "assigned")).toMatchObject({ party: "Bilal Store", note: "to Joe Driver" });
  });
});

describe("sales invoice list: delivery status", () => {
  const stateOf = async (inv: number) => {
    as(admin);
    return (await listDocs("sales_invoice")).find((r) => r.id === inv)!.delivery;
  };

  it("follows an invoice from not delivered to assigned, out for delivery and delivered; taking back resets it", async () => {
    const inv = await makeInvoice();
    expect(await stateOf(inv)).toEqual({ state: "not_delivered", man: null });

    const stop = await giveInvoice(inv);
    expect(await stateOf(inv)).toEqual({ state: "assigned", man: "Joe Driver" });

    as(joe);
    ok(await startRouteAction());
    expect(await stateOf(inv)).toEqual({ state: "out", man: "Joe Driver" });

    as(admin);
    ok(await unassignDeliveryAction(stop.id));
    expect(await stateOf(inv)).toEqual({ state: "not_delivered", man: null });

    const again = await giveInvoice(inv, samId, sam);
    const [l] = (await myStop(samId, again.id))!.lines;
    ok(await completeDeliveryAction(again.id, { lines: [{ lineId: l.id, qty: 12 }], paid: 0 }));
    expect(await stateOf(inv)).toEqual({ state: "delivered", man: null });
  });

  it("a partly delivered invoice says so; old invoices without a delivery are delivered", async () => {
    const inv = await makeInvoice();
    const stop = await giveInvoice(inv);
    const [l] = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 9, reason: "refused" }], paid: 0 }));
    expect(await stateOf(inv)).toEqual({ state: "partial", man: null });

    // An invoice that predates deliveries has delivered_at filled in by the migration: simulate one.
    const old = await makeInvoice(6);
    await db.update(salesInvoices).set({ deliveredAt: new Date() }).where(eq(salesInvoices.id, old));
    expect(await stateOf(old)).toEqual({ state: "delivered", man: null });
  });

  it("the live board only offers invoices to hand out, not orders waiting to be invoiced", async () => {
    const inv = await makeInvoice();
    as(admin);
    const live = await adminDeliveryData({ distributorId: tenantId });
    expect(live.readyInvoices.map((i) => i.id)).toEqual([inv]);
    expect(live).not.toHaveProperty("ready"); // the sales order from beforeEach is not listed
  });
});

describe("payment status of an invoice", () => {
  it("a new invoice is Pending; the delivery man's collection does not change it, the admin's receipt does", async () => {
    const inv = await makeInvoice();
    const label = async () => {
      as(admin);
      return (await listDocs("sales_invoice")).find((r) => r.id === inv)!.badge.label;
    };
    expect(await label()).toBe("Pending");
    const stop = await giveInvoice(inv);
    const [l] = await lineIds(stop.id);
    ok(await completeDeliveryAction(stop.id, { lines: [{ lineId: l.id, qty: 12 }], paid: "4000" }));
    expect(await label()).toBe("Pending"); // he took money, but it is not received by the office yet
    as(admin);
    const rc = await createReceipt({ customerId: (await db.select().from(salesInvoices))[0].customerId, amount: 4000, method: "cash", allocations: [{ invoiceId: inv, amount: 4000 }] });
    await submitReceipt(rc.id);
    expect(await label()).toBe("Partly Paid");
  });
});

describe("orders booked by the admin are billed at once", () => {
  it("confirming a new order makes its invoice; the order then waits for a delivery man", async () => {
    as(admin);
    const r = await createDocAction(
      "sales_order",
      { customerId: String(s.shop.id), salespersonId: String(s.ali.id), warehouseId: String(s.godown.id), lines: [{ itemId: String(s.tea.id), qty: 5, rate: "1000" }] },
      true,
    );
    expect(r.ok && !r.warning).toBe(true);
    const [inv] = await db.select().from(salesInvoices).where(eq(salesInvoices.soId, r.ok ? r.id! : 0));
    expect(inv.status).toBe("submitted");
    expect(Number(inv.total)).toBe(5000);
    expect((await readyInvoices()).some((x) => x.id === inv.id)).toBe(true);
  });
});
