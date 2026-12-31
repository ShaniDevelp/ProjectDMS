import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { authDb } from "@/db";
import { distributors } from "@/db/schema";
import { createGrn, submitGrn } from "@/server/purchasing";
import { createReceipt, createSalesOrder, submitAndInvoiceSalesOrder, submitReceipt } from "@/server/selling";
import { ownerOverview, ownerProducts, ownerTeam, resolveOwnerPeriod } from "@/server/owner";
import { today } from "@/server/util";
import { closeDb, resetDb, seedBasics } from "./helpers";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));

type Seed = Awaited<ReturnType<typeof seedBasics>>;
let s: Seed;
let tenant: number;

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
  tenant = (await authDb.select({ id: distributors.id }).from(distributors))[0].id;
});
afterAll(closeDb);

describe("owner dashboard", () => {
  it("periods: this month compares with the same days of last month", () => {
    const p = resolveOwnerPeriod({});
    expect(p.key).toBe("month");
    expect(p.from.slice(8)).toBe("01");
    expect(p.to).toBe(today());
    expect(p.prevTo < p.from).toBe(true);
    const c = resolveOwnerPeriod({ from: "2026-03-10", to: "2026-03-01" });
    expect(c).toMatchObject({ key: "custom", from: "2026-03-01", to: "2026-03-10", prevFrom: "2026-02-19", prevTo: "2026-02-28" });
  });

  it("reads sales, profit, collections, team and products without changing anything", async () => {
    const g = await createGrn({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 20, rate: 900 }] });
    await submitGrn(g.id);
    const so = await createSalesOrder({ customerId: s.shop.id, salespersonId: s.ali.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 5, rate: 1000 }] });
    const res = await submitAndInvoiceSalesOrder(so.id);
    expect(res.invoice).toBeTruthy();
    const r = await createReceipt({ customerId: s.shop.id, amount: 2000 });
    await submitReceipt(r.id);

    const p = resolveOwnerPeriod({ period: "month" });
    const o = await ownerOverview(p, tenant);
    expect(o.cur.sales).toBe(5000);
    expect(o.cur.profit).toBe(500);
    expect(o.cur.collected).toBe(2000);
    expect(o.receivable).toBe(3000);
    expect(o.stockValue).toBe(13500);
    expect(o.areas[0]).toMatchObject({ name: "Lahore", sales: 5000, shops: 1 });
    expect(o.months).toHaveLength(12);

    const t = await ownerTeam(p, tenant);
    expect(t.reps.find((x) => x.id === s.ali.id)).toMatchObject({ orders: 1, orderValue: 5000, sales: 5000, shops: 1, shopsOrdered: 1 });

    const pr = await ownerProducts(p);
    expect(pr.items[0]).toMatchObject({ id: s.tea.id, sales: 5000, qty: 5, profit: 500 });
    expect(pr.customers[0]).toMatchObject({ id: s.shop.id, sales: 5000, owes: 3000 });
    expect(pr.stock.value).toBe(13500);

    // Long ranges group by month.
    expect((await ownerOverview(resolveOwnerPeriod({ period: "year" }), tenant)).trendDaily).toBe(false);
  });
});
