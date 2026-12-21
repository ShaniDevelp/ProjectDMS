import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
import { saveCustomer, saveItem } from "@/server/masters";
import { createGrn, createPurchaseOrder, submitGrn, submitPurchaseOrder } from "@/server/purchasing";
import { shortOrderLines } from "@/server/queries";
import { createSalesOrder, submitSalesOrder } from "@/server/selling";
import { closeDb, resetDb, seedBasics } from "./helpers";

let s: Awaited<ReturnType<typeof seedBasics>>;

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
});
afterAll(closeDb);

describe("out of stock items on sales orders", () => {
  it("gives stock to the oldest order first and lists what is missing", async () => {
    const fresh = await saveItem({ code: "NEW1", name: "New Biscuit", pcsPerCarton: 1, sellRate: 50 });
    const other = await saveCustomer({ name: "Hamza Mart", customerType: "Retail shop", ownerName: "Owner", phone: "0300-7654321", address: "Mall Road", territoryId: s.city.id, creditLimit: 100000, creditDays: 7 });
    // 8 tea in stock.
    await createGrn({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 8, rate: 900 }] }).then((g) => submitGrn(g.id));
    const a = await createSalesOrder({ date: "2026-12-01", customerId: s.shop.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 5, tp: 1000 }, { itemId: fresh.id, qty: 3, tp: 50 }] });
    const b = await createSalesOrder({ date: "2026-12-02", customerId: other.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 6, tp: 1000 }] });
    await submitSalesOrder(a.id);
    await submitSalesOrder(b.id);
    const lines = await shortOrderLines();
    expect(lines.map((l) => [l.soId, l.item, l.short])).toEqual([
      [b.id, "Tea 950g", 3],
      [a.id, "New Biscuit", 3],
    ]);
    // Ordering the biscuits takes them off the list; a part order leaves the rest.
    const po = await createPurchaseOrder({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: fresh.id, qty: 3, rate: 40 }, { itemId: s.tea.id, qty: 1, rate: 900 }] });
    expect((await shortOrderLines()).map((l) => [l.item, l.short])).toEqual([["Tea 950g", 2]]);
    await submitPurchaseOrder(po.id);
    expect((await shortOrderLines()).map((l) => [l.item, l.short])).toEqual([["Tea 950g", 2]]);
  });
});
