"use server";

import type { DocKind, MasterKind } from "@/lib/docs-meta";
import { toError, type ActionResult } from "@/server/action-result";
import type { InvoicePrintData } from "@/components/InvoicePrint";
import { authorize } from "@/server/auth/dal";
import { docInfo, logActivity, logDoc, markRead, masterName } from "@/server/activity";
import { deleteDraft } from "@/server/drafts";
import * as inv from "@/server/inventory";
import { addNewItemStock, parseItemStock } from "@/server/item-stock";
import * as masters from "@/server/masters";
import * as pur from "@/server/purchasing";
import { getDoc, invoicePrintData } from "@/server/queries";
import { getBusiness } from "@/server/business";
import * as sel from "@/server/selling";

export type { ActionResult };

const CREATE: Record<DocKind, (input: unknown) => Promise<{ id: number }>> = {
  purchase_order: pur.createPurchaseOrder,
  grn: pur.createGrn,
  purchase_bill: pur.createPurchaseBill,
  supplier_payment: pur.createSupplierPayment,
  sales_order: sel.createSalesOrder,
  sales_invoice: sel.createSalesInvoice,
  sales_return: sel.createSalesReturn,
  receipt: sel.createReceipt,
  stock_transfer: inv.createStockTransfer,
  stock_adjustment: inv.createStockAdjustment,
};

const SUBMIT: Record<DocKind, (id: number) => Promise<void>> = {
  purchase_order: pur.submitPurchaseOrder,
  grn: pur.submitGrn,
  purchase_bill: pur.submitPurchaseBill,
  supplier_payment: pur.submitSupplierPayment,
  sales_order: sel.submitSalesOrder,
  sales_invoice: sel.submitSalesInvoice,
  sales_return: sel.submitSalesReturn,
  receipt: sel.submitReceipt,
  stock_transfer: inv.submitStockTransfer,
  stock_adjustment: inv.submitStockAdjustment,
};

const CANCEL: Record<DocKind, (id: number) => Promise<void>> = {
  purchase_order: pur.cancelPurchaseOrder,
  grn: pur.cancelGrn,
  purchase_bill: pur.cancelPurchaseBill,
  supplier_payment: pur.cancelSupplierPayment,
  sales_order: sel.cancelSalesOrder,
  sales_invoice: sel.cancelSalesInvoice,
  sales_return: sel.cancelSalesReturn,
  receipt: sel.cancelReceipt,
  stock_transfer: inv.cancelStockTransfer,
  stock_adjustment: inv.cancelStockAdjustment,
};

/** Confirm a sales order and bill it at once. Returns a warning when the order was confirmed but could not be billed. */
async function submitOrderAndBill(id: number): Promise<string | undefined> {
  const r = await sel.submitAndInvoiceSalesOrder(id);
  if (r.invoice) {
    await logDoc("submitted", "sales_invoice", r.invoice.id, undefined, "Invoice made automatically from the order");
    return undefined;
  }
  return `Order confirmed, but the invoice was not made: ${r.invoiceError}`;
}

/** Create a draft, and optionally submit it straight away. */
export async function createDocAction(kind: DocKind, input: unknown, submit: boolean): Promise<ActionResult> {
  let id: number | undefined;
  try {
    await authorize("admin");
    if (kind === "grn") return await createGrnsAction(input, submit);
    id = (await CREATE[kind](input)).id;
    let warning: string | undefined;
    if (submit && kind === "sales_order") warning = await submitOrderAndBill(id);
    else if (submit) await SUBMIT[kind](id);
    await logDoc(submit ? "submitted" : "created", kind, id);
    return { ok: true, id, warning };
  } catch (e) {
    const res = toError(e);
    if (id) await logDoc("created", kind, id, undefined, submit && !res.ok ? `Could not submit: ${res.error}` : undefined);
    // The draft was saved even though submit failed: send the user to it with the reason.
    if (id && !res.ok) return { ok: false, error: `Saved as draft, but could not submit: ${res.error}`, id };
    return res;
  }
}

/** Goods receipt, split into one per supplier when the lines name different suppliers. */
async function createGrnsAction(input: unknown, submit: boolean): Promise<ActionResult> {
  const ids = (await pur.createGrns(input)).map((g) => g.id);
  let done = 0;
  try {
    for (const id of ids) {
      if (submit) await pur.submitGrn(id);
      await logDoc(submit ? "submitted" : "created", "grn", id);
      done++;
    }
    return { ok: true, id: ids[0], ids };
  } catch (e) {
    const res = toError(e);
    for (const id of ids.slice(done)) await logDoc("created", "grn", id, undefined, res.ok ? undefined : `Could not submit: ${res.error}`);
    return res.ok ? res : { ok: false, error: `Saved as draft, but could not submit: ${res.error}`, id: ids[done] };
  }
}

/** New purchase order with "Receive goods": the order, confirmed, plus its goods receipt, submitted. Returns the receipt. */
export async function receivePurchaseOrderAction(input: unknown): Promise<ActionResult> {
  let grnId: number | undefined;
  try {
    await authorize("admin");
    const { po, grn } = await pur.createPurchaseOrderReceived(input);
    await logDoc("submitted", "purchase_order", po.id);
    grnId = grn.id;
    await pur.submitGrn(grn.id);
    await logDoc("submitted", "grn", grn.id);
    return { ok: true, id: grn.id };
  } catch (e) {
    const res = toError(e);
    if (grnId && !res.ok) {
      await logDoc("created", "grn", grnId, undefined, `Could not submit: ${res.error}`);
      return { ok: false, error: `Order confirmed and goods receipt saved as draft, but it could not be submitted: ${res.error}`, id: grnId };
    }
    return res;
  }
}

export async function docAction(kind: DocKind, id: number, action: "submit" | "cancel" | "delete" | "close" | "reopen"): Promise<ActionResult> {
  try {
    await authorize("admin");
    // A deleted draft is gone afterwards, so read its no / party first.
    const before = action === "delete" ? await docInfo(kind, id) : undefined;
    let warning: string | undefined;
    if (action === "submit" && kind === "sales_order") warning = await submitOrderAndBill(id);
    else if (action === "submit") await SUBMIT[kind](id);
    else if (action === "cancel") await CANCEL[kind](id);
    else if (action === "delete") await deleteDraft(kind, id);
    else if (kind === "purchase_order") await pur.setPurchaseOrderClosed(id, action === "close");
    else if (kind === "sales_order") await sel.setSalesOrderClosed(id, action === "close");
    else return { ok: false, error: "Not supported" };
    const done = { submit: "submitted", cancel: "cancelled", delete: "deleted", close: "closed", reopen: "reopened" } as const;
    await logDoc(done[action], kind, id, before);
    return { ok: true, id, warning };
  } catch (e) {
    return toError(e);
  }
}

const SAVE: Record<MasterKind, (input: unknown, id?: number) => Promise<unknown>> = {
  customers: masters.saveCustomer,
  items: masters.saveItem,
  suppliers: masters.saveSupplier,
  warehouses: masters.saveWarehouse,
  salespersons: masters.saveSalesperson,
  territories: masters.saveTerritory,
};

export async function saveMasterAction(
  kind: MasterKind,
  input: unknown,
  id?: number,
): Promise<{ ok: true; id?: number; row?: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    await authorize("admin");
    // New item with "Add to stock": checked first, posted after the item is saved.
    const stock = kind === "items" && !id ? await parseItemStock(input) : null;
    const row = (await SAVE[kind](input, id)) as Record<string, unknown> | undefined;
    const rowId = row ? Number(row.id) : id;
    const stockDoc = stock && rowId ? await addNewItemStock(rowId, stock) : null;
    await logActivity({ action: id ? "updated" : "added", entityKind: kind, entityId: rowId, ref: row?.name ? String(row.name) : null });
    if (stockDoc) await logDoc("submitted", stockDoc.kind, stockDoc.id);
    return { ok: true, id: row ? Number(row.id) : undefined, row: row ? JSON.parse(JSON.stringify(row)) : undefined };
  } catch (e) {
    const res = toError(e);
    return res.ok ? { ok: false, error: "Unknown error" } : { ok: false, error: res.error };
  }
}

/** Suppliers and warehouses for "Add to stock" on the new-item form. */
export async function itemStockOptionsAction(): Promise<{ suppliers: { id: number; name: string }[]; warehouses: { id: number; name: string }[] }> {
  await authorize("admin");
  const o = await masters.stockPickOptions();
  return o;
}

export async function deleteMasterAction(kind: MasterKind, id: number): Promise<ActionResult> {
  try {
    await authorize("admin");
    const name = await masterName(kind, id);
    await masters.deleteMaster(kind, id);
    await logActivity({ action: "deleted", entityKind: kind, entityId: id, ref: name });
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

/** Mark notifications read: given ids, or all of them. */
export async function markNotificationsReadAction(ids?: number[]): Promise<ActionResult> {
  try {
    await authorize("admin");
    await markRead(ids?.filter((i) => Number.isInteger(i) && i > 0));
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}

/** Bulk: bill what is still uninvoiced on each chosen order. Orders that cannot be billed are skipped with the reason. */
export async function invoiceOrdersAction(ids: number[]): Promise<{ ok: true; made: number; failed: string[] } | { ok: false; error: string }> {
  try {
    await authorize("admin");
    const list = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50);
    if (!list.length) return { ok: false, error: "Choose at least one order" };
    let made = 0;
    const failed: string[] = [];
    for (const id of list) {
      const r = await sel.billSalesOrder(id);
      if (r.invoice) {
        made++;
        await logDoc("submitted", "sales_invoice", r.invoice.id, undefined, "Invoice made from the order list");
      } else failed.push(r.invoiceError ?? "failed");
    }
    return { ok: true, made, failed };
  } catch (e) {
    const res = toError(e);
    return res.ok ? { ok: false, error: "Something went wrong" } : { ok: false, error: res.error };
  }
}

/** The paper copies of these invoices, for the in-app print preview. */
export async function invoicePrintsAction(ids: number[]): Promise<{ ok: true; sheets: InvoicePrintData[] } | { ok: false; error: string }> {
  try {
    const admin = await authorize("admin");
    const list = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50);
    if (!list.length) return { ok: false, error: "Choose at least one invoice" };
    const docs = (await Promise.all(list.map((id) => getDoc("sales_invoice", id)))).filter((d) => d !== null);
    if (!docs.length) return { ok: false, error: "Invoice not found" };
    return { ok: true, sheets: await Promise.all(docs.map(async (d) => invoicePrintData(d, await getBusiness(admin.distributorId)))) };
  } catch (e) {
    const res = toError(e);
    return { ok: false, error: res.ok ? "Something went wrong" : res.error };
  }
}
