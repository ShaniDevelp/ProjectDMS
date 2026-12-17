import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
import { db } from "@/db";
import { grns, items, stockAdjustments, stockBalances } from "@/db/schema";
import { addNewItemStock, parseItemStock } from "@/server/item-stock";
import { saveItem } from "@/server/masters";
import { closeDb, resetDb, seedBasics } from "./helpers";

type Seed = Awaited<ReturnType<typeof seedBasics>>;
let s: Seed;

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
});
afterAll(closeDb);

/** What the new-item form sends, then what the save action does with it. */
async function newItem(form: Record<string, unknown>) {
  const stock = await parseItemStock(form);
  const item = await saveItem(form);
  const doc = stock ? await addNewItemStock(item.id, stock) : null;
  return { item, doc };
}

async function qty(itemId: number) {
  const [b] = await db.select().from(stockBalances).where(and(eq(stockBalances.itemId, itemId), eq(stockBalances.warehouseId, s.godown.id)));
  return b?.qty ?? 0;
}

describe("new item: add to stock", () => {
  it("without the tick nothing is posted", async () => {
    const { item, doc } = await newItem({ name: "Panadol", buyRate: 10, stockQty: 50 });
    expect(doc).toBeNull();
    expect(await qty(item.id)).toBe(0);
  });

  it("platform supplier: a submitted goods receipt from that supplier", async () => {
    const { item, doc } = await newItem({
      name: "Ivax 2gm", buyRate: 120, hasBatch: true, batchNo: "A1", expiryDate: "2030-01-31",
      addStock: true, stockQty: 40, stockSupplier: String(s.supplier.id), stockWarehouse: s.godown.id,
    });
    expect(doc?.kind).toBe("grn");
    const [g] = await db.select().from(grns).where(eq(grns.id, doc!.id));
    expect(g.status).toBe("submitted");
    expect(g.supplierId).toBe(s.supplier.id);
    expect(Number(g.total)).toBe(4800);
    expect(await qty(item.id)).toBe(40);
  });

  it("Other: a submitted stock adjustment, no supplier", async () => {
    const { item, doc } = await newItem({
      name: "Brufen", buyRate: 5, addStock: true, stockQty: 100, stockSupplier: "other", stockWarehouse: s.godown.id,
    });
    expect(doc?.kind).toBe("stock_adjustment");
    const [a] = await db.select().from(stockAdjustments).where(eq(stockAdjustments.id, doc!.id));
    expect(a.status).toBe("submitted");
    expect(a.remarks).toMatch(/Other/);
    expect(await qty(item.id)).toBe(100);
  });

  it("bad stock entry saves nothing", async () => {
    const count = async () => (await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM items`)).rows[0].n;
    const before = await count();
    const base = { name: "Augmentin", buyRate: 50, addStock: true, stockWarehouse: s.godown.id };
    await expect(newItem({ ...base, stockSupplier: "other" })).rejects.toThrow(/quantity/i);
    await expect(newItem({ ...base, stockQty: 5 })).rejects.toThrow(/supplier/i);
    await expect(newItem({ ...base, stockQty: 5, stockSupplier: "999999" })).rejects.toThrow(/supplier/i);
    await expect(newItem({ ...base, stockQty: 5, stockSupplier: "other", hasBatch: true })).rejects.toThrow(/batch/i);
    expect(await count()).toBe(before);
    expect(await db.select().from(items).where(eq(items.name, "Augmentin"))).toHaveLength(0);
  });
});

describe("add stock from a short sales order", () => {
  it("purchase order supplier defaults to the item's last supplier", async () => {
    const { lastSupplierOf } = await import("@/server/queries");
    expect(await lastSupplierOf([s.tea.id])).toBeUndefined();
    const { item } = await newItem({
      name: "Minoxidil 100mg", buyRate: 30, addStock: true, stockQty: 10, stockSupplier: String(s.supplier.id), stockWarehouse: s.godown.id,
    });
    expect(await lastSupplierOf([s.tea.id, item.id])).toBe(String(s.supplier.id));
  });
});

describe("supplier Other on purchase order / GRN", () => {
  it("saves to one supplier named Other, made on first use", async () => {
    const { createGrn, createPurchaseOrder } = await import("@/server/purchasing");
    const { suppliers } = await import("@/db/schema");
    const po = await createPurchaseOrder({ supplierId: "other", warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 12, rate: 900 }] });
    const g = await createGrn({ supplierId: "other", warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 12, rate: 900 }] });
    const others = await db.select().from(suppliers).where(eq(suppliers.name, "Other"));
    expect(others).toHaveLength(1);
    expect(po.supplierId).toBe(others[0].id);
    expect(g.supplierId).toBe(others[0].id);
  });
});

describe("purchase order with Receive goods", () => {
  it("confirms the order and makes its goods receipt with batch, expiry and rejected", async () => {
    const { createPurchaseOrderReceived, submitGrn } = await import("@/server/purchasing");
    const { getDoc } = await import("@/server/queries");
    const { po, grn } = await createPurchaseOrderReceived({
      supplierId: s.supplier.id, warehouseId: s.godown.id, supplierRef: "CH-77",
      lines: [
        { itemId: s.oil.id, qty: 8, rate: 2500, rejectedQty: 1, batchNo: "OIL-9", expiryDate: "2029-06-30" },
        { itemId: s.tea.id, qty: 24, freeQty: 2, rate: 900 },
      ],
    });
    expect(po.status).toBe("draft"); // row as inserted; it is submitted right after
    await submitGrn(grn.id);
    const g = await getDoc("grn", grn.id);
    expect(g!.head.status).toBe("submitted");
    expect(g!.head.po_id).toBe(po.id);
    expect(g!.head.supplier_ref).toBe("CH-77");
    expect(g!.lines.map((l) => [Number(l.qty), Number(l.rejected_qty), Number(l.free_qty)])).toEqual([[8, 1, 0], [24, 0, 2]]);
    expect(String(g!.lines[0].batch)).toMatch(/OIL-9 \(exp 06\/2029\)/);
    expect(await qty(s.oil.id)).toBe(8);
    expect(await qty(s.tea.id)).toBe(26);
    const p = await getDoc("purchase_order", po.id);
    expect(p!.head.status).toBe("submitted");
    expect(String(p!.lines[0].batch)).toMatch(/OIL-9/);
    const { createPurchaseBill } = await import("@/server/purchasing");
    const bill = await createPurchaseBill({ grnId: grn.id, supplierId: s.supplier.id, lines: g!.lines.map((l) => ({ grnLineId: l.id, qty: l.qty, rate: l.rate })) });
    const b = await getDoc("purchase_bill", bill.id);
    expect(String(b!.lines[0].batch)).toMatch(/OIL-9 \(exp 06\/2029\)/);
  });

  it("supplier discount lowers the order, receipt and bill amounts and the stock cost", async () => {
    const { createPurchaseOrderReceived, submitGrn, createPurchaseBill } = await import("@/server/purchasing");
    const { getDoc } = await import("@/server/queries");
    const { po, grn } = await createPurchaseOrderReceived({
      supplierId: s.supplier.id, warehouseId: s.godown.id,
      lines: [{ itemId: s.tea.id, qty: 10, rate: 1000, discPct: 10 }],
    });
    await submitGrn(grn.id);
    const p = await getDoc("purchase_order", po.id);
    expect(Number(p!.head.total)).toBe(9000);
    expect(Number(p!.lines[0].disc_pct)).toBe(10);
    const g = await getDoc("grn", grn.id);
    expect(Number(g!.head.total)).toBe(9000);
    expect(Number(g!.lines[0].disc_pct)).toBe(10);
    const [bal] = await db.select().from(stockBalances).where(and(eq(stockBalances.itemId, s.tea.id), eq(stockBalances.warehouseId, s.godown.id)));
    expect(Number(bal.qty)).toBe(10);
    expect(Number(bal.value) / Number(bal.qty)).toBeCloseTo(900);
    const bill = await createPurchaseBill({ grnId: grn.id, supplierId: s.supplier.id, lines: [{ grnLineId: g!.lines[0].id, qty: 10, rate: 1000, discPct: 10 }] });
    expect(Number(bill.total)).toBe(9000);
    await expect(
      createPurchaseOrderReceived({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 1, rate: 1, discPct: 120 }] }),
    ).rejects.toThrow(/more than 100%/);
  });

  it("batch-tracked item without batch saves nothing", async () => {
    const { createPurchaseOrderReceived } = await import("@/server/purchasing");
    const { purchaseOrders } = await import("@/db/schema");
    await expect(
      createPurchaseOrderReceived({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.oil.id, qty: 8, rate: 2500 }] }),
    ).rejects.toThrow(/batch no\. and expiry date for: Cooking Oil 5L/);
    expect(await db.select().from(purchaseOrders)).toHaveLength(0);
  });
});
