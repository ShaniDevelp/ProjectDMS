import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDocAction, docAction, saveMasterAction } from "@/app/actions";
import { setTenantOverride } from "@/db";
import { authDb } from "@/db";
import { distributors } from "@/db/schema";
import { closeDb, makeUser, resetDb, seedBasics, tokenFor } from "./helpers";

// Act like a browser request: the session cookie decides who (and which distributor) is calling.
const jar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (jar.token && n === "dms_session" ? { name: n, value: jar.token } : undefined), set() {}, delete() {} }),
  headers: async () => new Headers(),
}));

type Seed = Awaited<ReturnType<typeof seedBasics>>;
let s: Seed;

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
  const [d] = await authDb.select().from(distributors);
  jar.token = await tokenFor((await makeUser(d.id)).id);
  setTenantOverride(null); // from here on the tenant comes from the cookie, as in production
});
afterAll(closeDb);

// Payloads below mirror what DocForm/MasterForm send: numbers as strings, empty strings, nulls.
describe("server actions with form-shaped input", () => {
  it("adjustment (opening) → sales order → invoice → receipt, then friendly errors", async () => {
    const adj = await createDocAction(
      "stock_adjustment",
      {
        date: "2026-11-01",
        remarks: null,
        warehouseId: String(s.godown.id),
        reason: "opening",
        lines: [{ itemId: String(s.tea.id), qtyChange: 24, rate: "900", batchNo: null, expiryDate: null }],
      },
      true,
    );
    expect(adj).toEqual({ ok: true, id: expect.any(Number) });

    const so = await createDocAction(
      "sales_order",
      {
        date: "2026-11-01",
        remarks: null,
        customerId: String(s.shop.id),
        salespersonId: null,
        warehouseId: String(s.godown.id),
        soId: null,
        lines: [{ soLineId: null, itemId: String(s.tea.id), qty: 14, rate: "1000" }],
      },
      true,
    );
    expect(so.ok).toBe(true);

    const inv = await createDocAction(
      "sales_invoice",
      {
        date: "2026-11-01",
        customerId: String(s.shop.id),
        salespersonId: "",
        warehouseId: String(s.godown.id),
        soId: null,
        lines: [{ soLineId: null, itemId: String(s.tea.id), qty: 30, rate: "1000" }],
      },
      true,
    );
    // Not enough stock: draft is kept and the reason is user-readable.
    expect(inv.ok).toBe(false);
    if (!inv.ok) {
      expect(inv.id).toEqual(expect.any(Number));
      expect(inv.error).toMatch(/Saved as draft.*Not enough stock of TEA950/);
      expect(await docAction("sales_invoice", inv.id!, "delete")).toEqual({ ok: true, id: inv.id });
    }

    const rc = await createDocAction(
      "receipt",
      { date: "2026-11-01", customerId: String(s.shop.id), salespersonId: null, amount: "500", method: "cash", reference: null, allocations: [] },
      true,
    );
    expect(rc.ok).toBe(true);

    const bad = await createDocAction("purchase_order", { supplierId: "", warehouseId: String(s.godown.id), lines: [] }, true);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/supplierId|Add at least one item/);
  });

  it("master save: blank credit limit means unlimited; duplicate names are friendly", async () => {
    const ok = await saveMasterAction("customers", { name: "New Shop", customerType: "Retail shop", ownerName: "Owner", phone: "0300-1234567", address: "Main Road", creditLimit: "", creditDays: "7", territoryId: "", salespersonId: "" });
    expect(ok).toMatchObject({ ok: true });
    const dup = await saveMasterAction("customers", { name: "New Shop", customerType: "Retail shop", ownerName: "Owner", phone: "0300-1234567", address: "Main Road", creditLimit: "", creditDays: "0" });
    expect(dup).toEqual({ ok: false, error: "That name or code already exists" });
  });

  it("customer: type, owner, phone and address are required", async () => {
    const res = await saveMasterAction("customers", { name: "No Contact Shop", customerType: "Retail shop", ownerName: "", phone: "0300-1234567", address: "X", creditLimit: "" });
    expect(res).toEqual({ ok: false, error: "Owner name is required" });
    const short = await saveMasterAction("customers", { name: "No Contact Shop", customerType: "Retail shop", ownerName: "A", phone: "123", address: "X", creditLimit: "" });
    expect(short).toEqual({ ok: false, error: "Phone number looks too short" });
  });
});
