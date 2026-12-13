import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { batches, items, suppliers, warehouses } from "@/db/schema";
import { deleteDraft } from "./drafts";
import { createStockAdjustment, submitStockAdjustment } from "./inventory";
import { createGrn, submitGrn } from "./purchasing";
import { DomainError } from "./util";

/**
 * "Add to stock" on the new-item form: the first stock of a new item.
 * A platform supplier → a submitted Goods Receipt from that supplier.
 * "Other" → a submitted stock adjustment (reason "other"), no supplier.
 */
export const OTHER_SUPPLIER = "other";

const itemStockInput = z.object({
  stockQty: z.coerce.number({ message: "Enter the quantity to add" }).int("Quantity must be whole pieces").min(1, "Enter the quantity to add"),
  stockSupplier: z.string().trim().min(1, "Pick the supplier"),
  stockWarehouse: z.coerce.number().int().positive("Pick the warehouse"),
  hasBatch: z.coerce.boolean().default(false),
  batchNo: z.string().trim().optional().nullable(),
  expiryDate: z.string().trim().optional().nullable(),
  buyRate: z.coerce.number().min(0).default(0),
});

export type ItemStock = z.infer<typeof itemStockInput> & { supplierId: number | null };

/** Null when the form did not ask for stock. Checked before the item is saved, so a bad entry saves nothing. */
export async function parseItemStock(input: unknown): Promise<ItemStock | null> {
  const raw = (input ?? {}) as Record<string, unknown>;
  if (!(raw.addStock === true || raw.addStock === "true" || raw.addStock === "on")) return null;
  const v = itemStockInput.parse(raw);
  if (v.hasBatch && (!v.batchNo || !v.expiryDate)) throw new DomainError("Enter the batch no. and expiry date of the stock");
  const [wh] = await db.select({ id: warehouses.id }).from(warehouses).where(eq(warehouses.id, v.stockWarehouse));
  if (!wh) throw new DomainError("Pick the warehouse");
  let supplierId: number | null = null;
  if (v.stockSupplier !== OTHER_SUPPLIER) {
    supplierId = Number(v.stockSupplier);
    const [s] = Number.isInteger(supplierId) && supplierId > 0 ? await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, supplierId)) : [];
    if (!s) throw new DomainError("Pick the supplier");
  }
  return { ...v, supplierId };
}

/** Posts the stock. If that fails the new item is removed again, so the user can simply retry. */
export async function addNewItemStock(itemId: number, s: ItemStock): Promise<{ kind: "grn" | "stock_adjustment"; id: number }> {
  const batch = s.hasBatch ? { batchNo: s.batchNo ?? null, expiryDate: s.expiryDate ?? null } : {};
  let doc: { kind: "grn" | "stock_adjustment"; id: number } | null = null;
  try {
    if (s.supplierId) {
      const g = await createGrn({
        supplierId: s.supplierId,
        warehouseId: s.stockWarehouse,
        remarks: "Stock added with new item",
        lines: [{ itemId, qty: s.stockQty, rate: s.buyRate, ...batch }],
      });
      doc = { kind: "grn", id: g.id };
      await submitGrn(g.id);
    } else {
      const a = await createStockAdjustment({
        warehouseId: s.stockWarehouse,
        reason: "other",
        remarks: "Stock added with new item · Supplier: Other",
        lines: [{ itemId, qtyChange: s.stockQty, rate: s.buyRate, ...batch }],
      });
      doc = { kind: "stock_adjustment", id: a.id };
      await submitStockAdjustment(a.id);
    }
    return doc;
  } catch (e) {
    if (doc) await deleteDraft(doc.kind, doc.id).catch(() => {});
    await db.delete(batches).where(eq(batches.itemId, itemId)).catch(() => {});
    await db.delete(items).where(eq(items.id, itemId)).catch(() => {});
    throw e;
  }
}
