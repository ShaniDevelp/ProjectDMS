import { and, eq, ilike, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Tx } from "@/db";
import {
  billLines,
  grnLines,
  grns,
  items,
  poLines,
  purchaseBills,
  purchaseOrders,
  supplierPaymentAllocations,
  supplierPayments,
  suppliers,
} from "@/db/schema";
import { autoAllocate, checkAllocations, openDocs } from "./allocation";
import { nextNo, SERIES } from "./numbering";
import { outstanding, postParty, reverseParty } from "./party";
import { ensureBatch, move, reverseStock } from "./stock";
import { assert, DomainError, m, r, round2, today, toNum } from "./util";
import { calcHeader, calcLine, extraFree, type CustomValues, type DocField } from "@/lib/doc-fields";
import { fieldsOf, valuesFor } from "./doc-fields";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");
const money = z.coerce.number().min(0);

// ───────────────────────── Purchase Order ─────────────────────────

const customIn = z.record(z.string(), z.unknown()).optional();
/** Header part: custom header columns, and whether required columns are checked (the form asks for that). */
const customHead = { custom: customIn, requireFields: z.coerce.boolean().default(false) };

/** Line money with the custom columns of this document: amount, values to save, snapshot, extra free pieces. */
function priceBuyLine(
  fields: DocField[],
  l: { qty: number; rate: number; discPct: number; custom?: unknown },
  opts: { carried?: CustomValues | null; required?: boolean },
) {
  const values = valuesFor(fields, l.custom, { carried: opts.carried, required: opts.required });
  const c = calcLine({ qty: l.qty, rate: l.rate, discPct: l.discPct, sales: false }, fields, values);
  return { amount: c.amount, custom: c.values, charges: c.customs, extra: extraFree(fields, values) };
}
/** Document total from the lines + header columns. */
function buyTotal(hf: DocField[], lines: { amount: number; qty: number }[], raw: unknown, opts: { carried?: CustomValues | null; required?: boolean }) {
  const values = valuesFor(hf, raw, opts);
  const h = calcHeader(round2(lines.reduce((s, l) => s + l.amount, 0)), lines.reduce((s, l) => s + l.qty, 0), hf, values);
  return { total: h.total, custom: h.values, charges: h.customs };
}

const discIn = z.coerce.number().min(0, "Discount can’t be negative").max(100, "Discount can’t be more than 100%").default(0);

export const poInput = z.object({
  supplierId: z.coerce.number().int().positive(),
  warehouseId: z.coerce.number().int().positive(),
  date: isoDate.default(today),
  remarks: z.string().optional().nullable(),
  ...customHead,
  lines: z
    .array(
      z.object({
        itemId: z.coerce.number().int().positive(),
        qty: z.coerce.number().int("Qty must be whole pieces").min(0),
        rate: money,
        custom: customIn,
        /** Free pieces under the supplier's scheme. A line can be free-only (qty 0). */
        freeQty: z.coerce.number().int("Free qty must be whole pieces").min(0).default(0),
        discPct: discIn,
      }),
    )
    .min(1, "Add at least one item")
    .refine((ls) => ls.every((l) => l.qty + l.freeQty > 0), "Each line needs a qty or free qty above 0"),
});

/** Value the supplier picker sends for "Other". */
export const OTHER_SUPPLIER = "other";

/** "Other" in the supplier picker → the supplier named "Other" (made the first time it is used). */
async function withOtherSupplier(input: unknown): Promise<unknown> {
  const raw = input as Record<string, unknown> | null;
  if (!raw || raw.supplierId !== OTHER_SUPPLIER) return input;
  return { ...raw, supplierId: await otherSupplierId() };
}

export async function otherSupplierId(): Promise<number> {
  const find = async () => (await db.select({ id: suppliers.id }).from(suppliers).where(ilike(suppliers.name, "other")).limit(1))[0];
  const found = await find();
  if (found) return found.id;
  await db.insert(suppliers).values({ name: "Other" }).onConflictDoNothing();
  const made = await find();
  if (!made) throw new DomainError("Could not set up the supplier \"Other\"");
  return made.id;
}

export async function createPurchaseOrder(input: unknown) {
  const v = poInput.parse(await withOtherSupplier(input));
  return db.transaction(async (tx) => {
    const [lf, hf] = await Promise.all([fieldsOf("purchase_order", "line"), fieldsOf("purchase_order", "header")]);
    const lines = v.lines.map((l) => {
      const p = priceBuyLine(lf, l, { required: v.requireFields });
      return { ...l, freeQty: l.freeQty + p.extra, amount: p.amount, custom: p.custom, charges: p.charges };
    });
    const head = buyTotal(hf, lines, v.custom, { required: v.requireFields });
    const total = head.total;
    const [po] = await tx
      .insert(purchaseOrders)
      .values({
        no: await nextNo(tx, SERIES.purchaseOrder, v.date),
        date: v.date,
        supplierId: v.supplierId,
        warehouseId: v.warehouseId,
        remarks: v.remarks ?? null,
        total: m(total),
        custom: head.custom,
        charges: head.charges,
      })
      .returning();
    await tx
      .insert(poLines)
      .values(lines.map((l) => ({ poId: po.id, itemId: l.itemId, qty: l.qty, freeQty: l.freeQty, rate: r(l.rate), discPct: String(l.discPct), amount: m(l.amount), custom: l.custom, charges: l.charges })));
    return po;
  });
}

/** Purchase order with "Receive goods": what arrived per line, on top of the order itself. */
const receiveLines = z.array(
  z.object({
    itemId: z.coerce.number().int().positive(),
    rejectedQty: z.coerce.number().int().min(0).default(0),
    batchNo: z.string().optional().nullable(),
    expiryDate: z.string().optional().nullable(),
  }),
);

/**
 * "Receive goods" on a new purchase order: the order is saved and confirmed, then a goods receipt for all of it is
 * made from it (draft). The caller submits that receipt, so a problem there leaves it as a draft to fix.
 * Batch no. / expiry of batch-tracked items are checked first, so nothing is saved when they are missing.
 */
export async function createPurchaseOrderReceived(input: unknown) {
  const raw = (await withOtherSupplier(input)) as Record<string, unknown>;
  const v = poInput.parse(raw);
  const extra = receiveLines.parse(raw.lines);
  const batched = await db.select({ id: items.id, name: items.name }).from(items).where(and(inArray(items.id, v.lines.map((l) => l.itemId)), eq(items.hasBatch, true)));
  const missing = v.lines.filter((l, i) => batched.some((b) => b.id === l.itemId) && (!extra[i]?.batchNo?.trim() || !extra[i]?.expiryDate));
  if (missing.length) throw new DomainError(`Enter the batch no. and expiry date for: ${missing.map((l) => batched.find((b) => b.id === l.itemId)?.name).join(", ")}`);
  const po = await createPurchaseOrder(v);
  await submitPurchaseOrder(po.id);
  const pls = await db.select().from(poLines).where(eq(poLines.poId, po.id)).orderBy(poLines.id);
  const poFields = await fieldsOf("purchase_order", "line");
  const grn = await createGrn({
    custom: po.custom,
    supplierId: po.supplierId,
    poId: po.id,
    warehouseId: po.warehouseId,
    date: po.date,
    supplierRef: typeof raw.supplierRef === "string" && raw.supplierRef.trim() ? raw.supplierRef.trim() : null,
    remarks: po.remarks,
    lines: pls.map((pl, i) => ({
      poLineId: pl.id,
      itemId: pl.itemId,
      qty: pl.qty,
      // Free pieces from the order's "Free qty" columns come back through the receipt's own columns.
      freeQty: Math.max(0, pl.freeQty - extraFree(poFields, pl.custom)),
      rate: toNum(pl.rate),
      discPct: toNum(pl.discPct),
      custom: pl.custom,
      rejectedQty: extra[i]?.rejectedQty ?? 0,
      batchNo: extra[i]?.batchNo ?? null,
      expiryDate: extra[i]?.expiryDate || null,
    })),
  });
  return { po, grn };
}

async function lockPo(tx: Tx, id: number) {
  const [po] = await tx.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).for("update");
  if (!po) throw new DomainError(`Purchase order #${id} not found`);
  return po;
}

export async function submitPurchaseOrder(id: number) {
  return db.transaction(async (tx) => {
    const po = await lockPo(tx, id);
    assert(po.status === "draft", `${po.no} is ${po.status}, only drafts can be submitted`);
    await tx.update(purchaseOrders).set({ status: "submitted", submittedAt: new Date() }).where(eq(purchaseOrders.id, id));
  });
}

export async function cancelPurchaseOrder(id: number) {
  return db.transaction(async (tx) => {
    const po = await lockPo(tx, id);
    assert(po.status === "submitted", `${po.no} is ${po.status}`);
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(grns)
      .where(and(eq(grns.poId, id), eq(grns.status, "submitted")));
    assert(n === 0, `${po.no} has goods receipts. Cancel them first.`);
    await tx.update(purchaseOrders).set({ status: "cancelled", cancelledAt: new Date() }).where(eq(purchaseOrders.id, id));
  });
}

/** Close a short-received PO so its pending qty stops counting as "on order". */
export async function setPurchaseOrderClosed(id: number, closed: boolean) {
  return db.transaction(async (tx) => {
    const po = await lockPo(tx, id);
    assert(po.status === "submitted", `${po.no} is ${po.status}`);
    await tx.update(purchaseOrders).set({ closed }).where(eq(purchaseOrders.id, id));
  });
}

async function recomputeReceived(tx: Tx, poLineIds: number[]) {
  if (!poLineIds.length) return;
  await tx.execute(sql`
    UPDATE po_lines pl SET received_qty = coalesce((
      SELECT sum(gl.qty) FROM grn_lines gl JOIN grns g ON g.id = gl.grn_id
      WHERE gl.po_line_id = pl.id AND g.status = 'submitted'), 0)
    WHERE pl.id IN ${sql.raw(`(${poLineIds.join(",")})`)}`);
}

// ───────────────────────── Goods Receipt (GRN) ─────────────────────────

export const grnInput = z.object({
  supplierId: z.coerce.number().int().positive(),
  poId: z.coerce.number().int().positive().optional().nullable(),
  warehouseId: z.coerce.number().int().positive(),
  date: isoDate.default(today),
  supplierRef: z.string().optional().nullable(),
  remarks: z.string().optional().nullable(),
  ...customHead,
  lines: z
    .array(
      z.object({
        poLineId: z.coerce.number().int().positive().optional().nullable(),
        /** Who this line came from, when not the receipt supplier. The receipt is split by supplier. */
        supplierId: z.coerce.number().int().positive().optional().nullable(),
        custom: customIn,
        itemId: z.coerce.number().int().positive(),
        qty: z.coerce.number().int().min(0),
        rejectedQty: z.coerce.number().int().min(0).default(0),
        /** Free pieces received under a supplier scheme (stock at zero cost, not billed). */
        freeQty: z.coerce.number().int("Free qty must be whole pieces").min(0).default(0),
        rate: money,
        discPct: discIn,
        batchNo: z.string().optional().nullable(),
        expiryDate: isoDate.optional().nullable().or(z.literal("").transform(() => null)),
      }),
    )
    .min(1, "Add at least one item"),
});

export async function createGrn(input: unknown) {
  return (await createGrns(input))[0];
}

/**
 * Goods receipt(s): one per supplier when the lines name different suppliers, all from the same
 * purchase order. Document-level charges carried from the order go on the first one only.
 */
export async function createGrns(input: unknown) {
  const raw = (await withOtherSupplier(input)) as Record<string, unknown> | null;
  const rawLines = Array.isArray(raw?.lines) ? (raw.lines as Record<string, unknown>[]) : [];
  const other = rawLines.some((l) => l?.supplierId === OTHER_SUPPLIER) ? await otherSupplierId() : null;
  const v = grnInput.parse(raw && { ...raw, lines: rawLines.map((l) => (l?.supplierId === OTHER_SUPPLIER ? { ...l, supplierId: other } : l)) });
  const lines = v.lines.filter((l) => l.qty > 0 || l.rejectedQty > 0 || l.freeQty > 0);
  assert(lines.length > 0, "Enter a received, free or rejected qty on at least one line");
  const groups = new Map<number, typeof lines>();
  for (const l of lines) {
    const sid = l.supplierId ?? v.supplierId;
    groups.set(sid, [...(groups.get(sid) ?? []), l]);
  }
  return db.transaction(async (tx) => {
    const ids = [...groups.keys()];
    const found = await tx.select({ id: suppliers.id }).from(suppliers).where(inArray(suppliers.id, ids));
    assert(found.length === ids.length, "That supplier no longer exists");
    const out: (typeof grns.$inferSelect)[] = [];
    for (const [supplierId, ls] of groups) out.push(await grnTx(tx, { ...v, supplierId, lines: ls }, out.length === 0));
    return out;
  });
}

async function grnTx(tx: Tx, v: z.infer<typeof grnInput>, first: boolean) {
  {
    const lines = v.lines;
    const [lf, hf] = await Promise.all([fieldsOf("grn", "line"), fieldsOf("grn", "header")]);
    let pls: (typeof poLines.$inferSelect)[] = [];
    let poCustom: CustomValues | null = null;
    if (v.poId) {
      const po = await lockPo(tx, v.poId);
      assert(po.status === "submitted" && !po.closed, `${po.no} is not open for receiving`);
      poCustom = po.custom;
      const ids = lines.map((l) => l.poLineId).filter((x): x is number => !!x);
      pls = ids.length ? await tx.select().from(poLines).where(inArray(poLines.id, ids)) : [];
      for (const l of lines) {
        if (!l.poLineId) continue;
        const pl = pls.find((p) => p.id === l.poLineId);
        assert(pl && pl.poId === v.poId && pl.itemId === l.itemId, "GRN line does not match the purchase order");
      }
    }
    const rows = lines.map((l) => {
      const carried = l.poLineId ? pls.find((p) => p.id === l.poLineId)?.custom : null;
      const p = priceBuyLine(lf, l, { carried, required: v.requireFields });
      return { ...l, freeQty: l.freeQty + p.extra, amount: p.amount, custom: p.custom, charges: p.charges };
    });
    const head = buyTotal(hf, rows, first ? v.custom : {}, { carried: first ? poCustom : null, required: v.requireFields });
    const total = head.total;
    const [g] = await tx
      .insert(grns)
      .values({
        no: await nextNo(tx, SERIES.grn, v.date),
        date: v.date,
        supplierId: v.supplierId,
        poId: v.poId ?? null,
        warehouseId: v.warehouseId,
        supplierRef: v.supplierRef ?? null,
        remarks: v.remarks ?? null,
        total: m(total),
        custom: head.custom,
        charges: head.charges,
      })
      .returning();
    await tx.insert(grnLines).values(
      rows.map((l) => ({
        grnId: g.id,
        poLineId: l.poLineId ?? null,
        itemId: l.itemId,
        qty: l.qty,
        rejectedQty: l.rejectedQty,
        freeQty: l.freeQty,
        rate: r(l.rate),
        discPct: String(l.discPct),
        amount: m(l.amount),
        custom: l.custom,
        charges: l.charges,
        batchNo: l.batchNo?.trim() || null,
        expiryDate: l.expiryDate || null,
      })),
    );
    return g;
  }
}

async function lockGrn(tx: Tx, id: number) {
  const [g] = await tx.select().from(grns).where(eq(grns.id, id)).for("update");
  if (!g) throw new DomainError(`Goods receipt #${id} not found`);
  return g;
}

export async function submitGrn(id: number) {
  return db.transaction(async (tx) => {
    const g = await lockGrn(tx, id);
    assert(g.status === "draft", `${g.no} is ${g.status}, only drafts can be submitted`);
    if (g.poId) {
      const po = await lockPo(tx, g.poId);
      assert(po.status === "submitted" && !po.closed, `${po.no} is not open for receiving`);
    }
    const lines = await tx
      .select({ line: grnLines, hasBatch: items.hasBatch, itemName: items.name })
      .from(grnLines)
      .innerJoin(items, eq(items.id, grnLines.itemId))
      .where(eq(grnLines.grnId, id))
      .orderBy(grnLines.itemId);
    for (const { line, hasBatch, itemName } of lines) {
      if (line.qty === 0 && line.freeQty === 0) continue;
      let batchId: number | null = null;
      if (hasBatch) {
        assert(!!line.batchNo?.trim() && !!line.expiryDate, `${itemName} is batch tracked: enter its batch no. and expiry date`);
        batchId = await ensureBatch(tx, line.itemId, line.batchNo ?? "", line.expiryDate);
        await tx.update(grnLines).set({ batchId }).where(eq(grnLines.id, line.id));
      }
      const base = { itemId: line.itemId, warehouseId: g.warehouseId, batchId, voucherType: "grn", voucherId: id, voucherLineId: line.id };
      // Paid pieces go in at what they cost after discounts / taxes / charges on the line.
      if (line.qty > 0) await move(tx, { ...base, qty: line.qty, rate: toNum(line.amount) / line.qty });
      // Free goods: separate stock entry at zero cost, which lowers the average cost of the item.
      if (line.freeQty > 0) await move(tx, { ...base, qty: line.freeQty, rate: 0 });
    }
    // Flip status first: the recompute sums *submitted* GRN lines, including this one.
    await tx.update(grns).set({ status: "submitted", submittedAt: new Date() }).where(eq(grns.id, id));
    const poLineIds = lines.map((l) => l.line.poLineId).filter((x): x is number => !!x);
    await recomputeReceived(tx, poLineIds);
    if (poLineIds.length) {
      const over = await tx.select().from(poLines).where(and(inArray(poLines.id, poLineIds), sql`${poLines.receivedQty} > ${poLines.qty}`));
      assert(over.length === 0, "Received qty is more than ordered qty on the purchase order");
    }
  });
}

export async function cancelGrn(id: number) {
  return db.transaction(async (tx) => {
    const g = await lockGrn(tx, id);
    assert(g.status === "submitted", `${g.no} is ${g.status}`);
    const lines = await tx.select().from(grnLines).where(eq(grnLines.grnId, id));
    assert(!lines.some((l) => l.billedQty > 0), `${g.no} has purchase bills. Cancel them first.`);
    await reverseStock(tx, "grn", id);
    await tx.update(grns).set({ status: "cancelled", cancelledAt: new Date() }).where(eq(grns.id, id));
    await recomputeReceived(
      tx,
      lines.map((l) => l.poLineId).filter((x): x is number => !!x),
    );
  });
}

// ───────────────────────── Purchase Bill ─────────────────────────

export const billInput = z.object({
  supplierId: z.coerce.number().int().positive(),
  grnId: z.coerce.number().int().positive(),
  date: isoDate.default(today),
  dueDate: isoDate.optional().nullable().or(z.literal("").transform(() => null)),
  supplierBillNo: z.string().optional().nullable(),
  remarks: z.string().optional().nullable(),
  ...customHead,
  lines: z
    .array(z.object({ grnLineId: z.coerce.number().int().positive(), qty: z.coerce.number().int().min(0), rate: money, discPct: discIn, custom: customIn }))
    .min(1),
});

export async function createPurchaseBill(input: unknown) {
  const v = billInput.parse(input);
  return db.transaction(async (tx) => {
    const g = await lockGrn(tx, v.grnId);
    assert(g.status === "submitted", `${g.no} must be submitted before billing`);
    assert(g.supplierId === v.supplierId, `${g.no} belongs to another supplier`);
    const gls = await tx.select().from(grnLines).where(eq(grnLines.grnId, v.grnId));
    const [lf, hf] = await Promise.all([fieldsOf("purchase_bill", "line"), fieldsOf("purchase_bill", "header")]);
    const lines = v.lines
      .filter((l) => l.qty > 0)
      .map((l) => {
        const gl = gls.find((x) => x.id === l.grnLineId);
        assert(gl, "Bill line does not match the goods receipt");
        const p = priceBuyLine(lf, l, { carried: gl.custom, required: v.requireFields });
        return { ...l, itemId: gl.itemId, amount: p.amount, custom: p.custom, charges: p.charges };
      });
    assert(lines.length > 0, "Enter a qty on at least one line");
    const head = buyTotal(hf, lines, v.custom, { carried: g.custom, required: v.requireFields });
    const total = head.total;
    const [b] = await tx
      .insert(purchaseBills)
      .values({
        no: await nextNo(tx, SERIES.purchaseBill, v.date),
        date: v.date,
        dueDate: v.dueDate ?? null,
        supplierId: v.supplierId,
        grnId: v.grnId,
        supplierBillNo: v.supplierBillNo ?? null,
        remarks: v.remarks ?? null,
        total: m(total),
        custom: head.custom,
        charges: head.charges,
      })
      .returning();
    await tx
      .insert(billLines)
      .values(lines.map((l) => ({ billId: b.id, grnLineId: l.grnLineId, itemId: l.itemId, qty: l.qty, rate: r(l.rate), discPct: String(l.discPct), amount: m(l.amount), custom: l.custom, charges: l.charges })));
    return b;
  });
}

async function recomputeBilled(tx: Tx, grnLineIds: number[]) {
  if (!grnLineIds.length) return;
  await tx.execute(sql`
    UPDATE grn_lines gl SET billed_qty = coalesce((
      SELECT sum(bl.qty) FROM bill_lines bl JOIN purchase_bills b ON b.id = bl.bill_id
      WHERE bl.grn_line_id = gl.id AND b.status = 'submitted'), 0)
    WHERE gl.id IN ${sql.raw(`(${grnLineIds.join(",")})`)}`);
}

async function lockBill(tx: Tx, id: number) {
  const [b] = await tx.select().from(purchaseBills).where(eq(purchaseBills.id, id)).for("update");
  if (!b) throw new DomainError(`Purchase bill #${id} not found`);
  return b;
}

export async function submitPurchaseBill(id: number) {
  return db.transaction(async (tx) => {
    const b = await lockBill(tx, id);
    assert(b.status === "draft", `${b.no} is ${b.status}, only drafts can be submitted`);
    const g = await lockGrn(tx, b.grnId!);
    assert(g.status === "submitted", `${g.no} is ${g.status}`);
    const lines = await tx.select().from(billLines).where(eq(billLines.billId, id));
    const ids = lines.map((l) => l.grnLineId);
    await tx.update(purchaseBills).set({ status: "submitted", submittedAt: new Date() }).where(eq(purchaseBills.id, id));
    await recomputeBilled(tx, ids);
    const over = await tx.select().from(grnLines).where(and(inArray(grnLines.id, ids), sql`${grnLines.billedQty} > ${grnLines.qty}`));
    assert(over.length === 0, "Billed qty is more than received qty on the goods receipt");
    await postParty(tx, {
      date: b.date,
      partyType: "supplier",
      partyId: b.supplierId,
      amount: toNum(b.total),
      voucherType: "purchase_bill",
      voucherId: id,
      againstType: "purchase_bill",
      againstId: id,
      dueDate: b.dueDate ?? b.date,
    });
  });
}

export async function cancelPurchaseBill(id: number) {
  return db.transaction(async (tx) => {
    const b = await lockBill(tx, id);
    assert(b.status === "submitted", `${b.no} is ${b.status}`);
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(supplierPaymentAllocations)
      .innerJoin(supplierPayments, eq(supplierPayments.id, supplierPaymentAllocations.paymentId))
      .where(and(eq(supplierPaymentAllocations.billId, id), eq(supplierPayments.status, "submitted")));
    assert(n === 0, `${b.no} has payments against it. Cancel them first.`);
    await reverseParty(tx, "purchase_bill", id, today());
    await tx.update(purchaseBills).set({ status: "cancelled", cancelledAt: new Date() }).where(eq(purchaseBills.id, id));
    const lines = await tx.select().from(billLines).where(eq(billLines.billId, id));
    await recomputeBilled(
      tx,
      lines.map((l) => l.grnLineId),
    );
  });
}

// ───────────────────────── Supplier Payment ─────────────────────────

export const supplierPaymentInput = z.object({
  supplierId: z.coerce.number().int().positive(),
  amount: z.coerce.number().positive("Amount must be more than 0"),
  method: z.enum(["cash", "bank", "cheque"]).default("cash"),
  reference: z.string().optional().nullable(),
  date: isoDate.default(today),
  remarks: z.string().optional().nullable(),
  /** Empty = allocate automatically, oldest due bill first, at submit. */
  allocations: z.array(z.object({ billId: z.coerce.number().int().positive(), amount: z.coerce.number().positive() })).default([]),
});

export async function createSupplierPayment(input: unknown) {
  const v = supplierPaymentInput.parse(input);
  return db.transaction(async (tx) => {
    const [p] = await tx
      .insert(supplierPayments)
      .values({
        no: await nextNo(tx, SERIES.supplierPayment, v.date),
        date: v.date,
        supplierId: v.supplierId,
        amount: m(v.amount),
        method: v.method,
        reference: v.reference ?? null,
        remarks: v.remarks ?? null,
      })
      .returning();
    if (v.allocations.length) {
      await tx.insert(supplierPaymentAllocations).values(v.allocations.map((a) => ({ paymentId: p.id, billId: a.billId, amount: m(a.amount) })));
    }
    return p;
  });
}

export async function submitSupplierPayment(id: number) {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(supplierPayments).where(eq(supplierPayments.id, id)).for("update");
    if (!p) throw new DomainError(`Payment #${id} not found`);
    assert(p.status === "draft", `${p.no} is ${p.status}, only drafts can be submitted`);
    const amount = toNum(p.amount);
    const docs = await openDocs(tx, "supplier", p.supplierId, "purchase_bill");
    let allocs = (await tx.select().from(supplierPaymentAllocations).where(eq(supplierPaymentAllocations.paymentId, id))).map((a) => ({
      docId: a.billId,
      amount: toNum(a.amount),
    }));
    if (!allocs.length) {
      allocs = autoAllocate(amount, docs);
      if (allocs.length) {
        await tx.insert(supplierPaymentAllocations).values(allocs.map((a) => ({ paymentId: id, billId: a.docId, amount: m(a.amount) })));
      }
    }
    const allocated = checkAllocations(amount, allocs, docs, "bill");
    for (const a of allocs) {
      await postParty(tx, {
        date: p.date,
        partyType: "supplier",
        partyId: p.supplierId,
        amount: -a.amount,
        voucherType: "supplier_payment",
        voucherId: id,
        againstType: "purchase_bill",
        againstId: a.docId,
      });
    }
    await postParty(tx, {
      date: p.date,
      partyType: "supplier",
      partyId: p.supplierId,
      amount: -round2(amount - allocated),
      voucherType: "supplier_payment",
      voucherId: id,
      againstType: "supplier_payment",
      againstId: id,
    });
    await tx.update(supplierPayments).set({ status: "submitted", submittedAt: new Date() }).where(eq(supplierPayments.id, id));
  });
}

export async function cancelSupplierPayment(id: number) {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(supplierPayments).where(eq(supplierPayments.id, id)).for("update");
    if (!p) throw new DomainError(`Payment #${id} not found`);
    assert(p.status === "submitted", `${p.no} is ${p.status}`);
    await reverseParty(tx, "supplier_payment", id, today());
    await tx.update(supplierPayments).set({ status: "cancelled", cancelledAt: new Date() }).where(eq(supplierPayments.id, id));
  });
}

export async function billOutstanding(billId: number) {
  return outstanding(db, "purchase_bill", billId);
}
