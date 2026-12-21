import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
import { saveCustomer, saveSupplier } from "@/server/masters";
import { getDoc } from "@/server/queries";
import { createGrn, createPurchaseOrder, submitPurchaseOrder } from "@/server/purchasing";
import { createSalesInvoice, createSalesOrder, submitSalesOrder } from "@/server/selling";
import { closeDb, resetDb, seedBasics } from "./helpers";

let s: Awaited<ReturnType<typeof seedBasics>>;

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
});
afterAll(closeDb);

describe("invoice from an order", () => {
  it("can be billed to a different customer", async () => {
    const other = await saveCustomer({ name: "Hamza Mart", customerType: "Retail shop", ownerName: "Owner", phone: "0300-7654321", address: "Mall Road", territoryId: s.city.id, creditLimit: 100000, creditDays: 7 });
    const so = await createSalesOrder({ customerId: s.shop.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 5, tp: 1000 }] });
    await submitSalesOrder(so.id);
    const [sl] = (await getDoc("sales_order", so.id))!.lines;
    const inv = await createSalesInvoice({ customerId: other.id, soId: so.id, warehouseId: s.godown.id, lines: [{ soLineId: sl.id, itemId: s.tea.id, qty: 5 }] });
    expect(inv.customerId).toBe(other.id);
    expect(inv.soId).toBe(so.id);
  });

  it("goods receipt from an order can take a different supplier", async () => {
    const other = await saveSupplier({ name: "XYZ Traders" });
    const po = await createPurchaseOrder({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 10, rate: 900 }] });
    await submitPurchaseOrder(po.id);
    const [pl] = (await getDoc("purchase_order", po.id))!.lines;
    const g = await createGrn({ supplierId: other.id, warehouseId: s.godown.id, poId: po.id, lines: [{ poLineId: pl.id, itemId: s.tea.id, qty: 10, rate: 900 }] });
    expect(g.supplierId).toBe(other.id);
    expect(g.poId).toBe(po.id);
  });
});

describe("goods receipt split by supplier", () => {
  it("one receipt per supplier, all on the same purchase order", async () => {
    const { createGrns, submitGrn } = await import("@/server/purchasing");
    const { getDoc } = await import("@/server/queries");
    const other = await saveSupplier({ name: "XYZ Traders" });
    const po = await createPurchaseOrder({
      supplierId: s.supplier.id,
      warehouseId: s.godown.id,
      lines: [
        { itemId: s.tea.id, qty: 10, rate: 900 },
        { itemId: s.oil.id, qty: 4, rate: 2500 },
      ],
    });
    await submitPurchaseOrder(po.id);
    const [tl, ol] = (await getDoc("purchase_order", po.id))!.lines;
    const gs = await createGrns({
      supplierId: s.supplier.id,
      warehouseId: s.godown.id,
      poId: po.id,
      lines: [
        { poLineId: tl.id, itemId: s.tea.id, qty: 10, rate: 900 },
        { poLineId: ol.id, itemId: s.oil.id, qty: 4, rate: 2500, supplierId: other.id, batchNo: "B1", expiryDate: "2028-01-31" },
      ],
    });
    expect(gs.map((g) => [g.supplierId, g.poId, Number(g.total)])).toEqual([
      [s.supplier.id, po.id, 9000],
      [other.id, po.id, 10000],
    ]);
    for (const g of gs) await submitGrn(g.id);
    const lines = (await getDoc("purchase_order", po.id))!.lines as { received_qty: number }[];
    expect(lines.map((l) => Number(l.received_qty))).toEqual([10, 4]);
  });

  it("rejects a supplier that does not exist", async () => {
    const { createGrns } = await import("@/server/purchasing");
    await expect(
      createGrns({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 1, rate: 900, supplierId: 999999 }] }),
    ).rejects.toThrow("That supplier no longer exists");
  });
});
