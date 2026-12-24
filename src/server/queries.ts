import "server-only";
import type { BusinessProfile } from "./business";
import { sql, type SQL } from "drizzle-orm";
import { coversShop, shopRepIdSql, shopRepsSql } from "./coverage";
import { connection } from "next/server";
import { db } from "@/db";
import type { InvoicePrintData } from "@/components/InvoicePrint";
import type { GrnPrintData } from "@/components/GrnPrint";
import { fmtValue, MONEY_ROLES, resolveColumns, type ChargeSnap, type CustomValues, type DocField } from "@/lib/doc-fields";
import { allFields, docSetup } from "./doc-fields";

export type PrintColumn = { key: string; label: string; field: DocField | null };
/** Paper columns (layout "print") and the document-level custom values / charges of a printed document. */
async function printSetup(kind: "sales_invoice" | "grn", head: Record<string, unknown>) {
  const setup = await docSetup(kind);
  const hv = (head.custom ?? {}) as CustomValues;
  return {
    columns: resolveColumns(kind, "print", setup.layout, setup.fields)
      .filter((c) => c.show)
      .map((c): PrintColumn => ({ key: c.key, label: c.label, field: c.field ?? null })),
    headFields: setup.fields
      .filter((f) => f.scope === "header" && f.role === "info" && hv[String(f.id)] !== undefined && hv[String(f.id)] !== null && hv[String(f.id)] !== "")
      .map((f) => ({ label: f.label, value: fmtValue(f, hv[String(f.id)]) })),
    headCharges: ((head.charges ?? []) as ChargeSnap[]).filter((c) => c.amount),
  };
}
import { invoiceDelivery } from "@/lib/delivery-meta";
import type { DocKind } from "@/lib/docs-meta";
import { collectorSalespersonId, toReceiveSql } from "./collector";
import { creditStatus } from "./selling";
import { today, toNum } from "./util";

type Row = Record<string, unknown>;

async function q<T = Row>(query: SQL): Promise<T[]> {
  await connection(); // always read fresh at request time
  return (await db.execute(query)).rows as T[];
}

const n = (v: unknown) => toNum(v as string);

// ───────────────────────── derived statuses ─────────────────────────

export type Badge = { label: string; tone: "gray" | "blue" | "amber" | "green" | "red" };

function lifecycle(status: string): Badge | null {
  if (status === "draft") return { label: "Draft", tone: "gray" };
  if (status === "cancelled") return { label: "Cancelled", tone: "red" };
  return null;
}

function progressBadge(done: number, total: number, words: [string, string, string]): Badge {
  if (total <= 0 || done <= 0) return { label: words[0], tone: "amber" };
  if (done < total) return { label: words[1], tone: "blue" };
  return { label: words[2], tone: "green" };
}

/**
 * Sales order: invoicing and delivery are separate steps. Invoiced means an invoice exists;
 * Delivered only once the delivery man has actually delivered (`done_qty` = delivered qty).
 */
function salesOrderBadge(r: Row): Badge {
  const total = n(r.total_qty);
  const invoiced = n(r.invoiced_total);
  const delivered = n(r.done_qty);
  if (total > 0 && delivered >= total) return { label: "Delivered", tone: "green" };
  if (delivered > 0) return { label: "Partly Delivered", tone: "blue" };
  if (r.open_del === "out") return { label: "Out for Delivery", tone: "blue" };
  if (r.open_del === "assigned") return { label: "Assigned to Delivery Man", tone: "blue" };
  if (total > 0 && invoiced >= total) return { label: "Invoiced", tone: "blue" };
  if (invoiced > 0) return { label: "Partly Invoiced", tone: "amber" };
  return { label: "To Invoice", tone: "amber" };
}

/** Sales order progress columns: qty ordered / invoiced / delivered (net of returns) and the open delivery, if any. */
export const soProgressSql = (id: SQL) => sql`
  (SELECT sum(qty) FROM so_lines WHERE so_id = ${id}) AS total_qty,
  (SELECT sum(least(invoiced_qty, qty)) FROM so_lines WHERE so_id = ${id}) AS invoiced_total,
  (SELECT coalesce(sum(il.qty - il.returned_qty), 0) FROM invoice_lines il JOIN sales_invoices i ON i.id = il.invoice_id
    WHERE i.so_id = ${id} AND i.status = 'submitted' AND i.delivered_at IS NOT NULL) AS done_qty,
  (SELECT coalesce(sum(greatest(sl.qty - coalesce((SELECT sum(il.qty - il.returned_qty) FROM invoice_lines il JOIN sales_invoices i ON i.id = il.invoice_id
      WHERE il.so_line_id = sl.id AND i.status = 'submitted' AND i.delivered_at IS NOT NULL), 0), 0) * sl.rate), 0) FROM so_lines sl WHERE sl.so_id = ${id}) AS pending_amt,
  (SELECT x.status FROM deliveries x WHERE x.status IN ('assigned', 'out')
    AND (x.so_id = ${id} OR x.invoice_id IN (SELECT id FROM sales_invoices WHERE so_id = ${id} AND status = 'submitted'))
    ORDER BY (x.status = 'out') DESC, x.id DESC LIMIT 1) AS open_del`;

function payBadge(total: number, open: number, due: string | null): Badge {
  if (open <= 0) return { label: total > 0 ? "Paid" : "Settled", tone: "green" };
  if (due && due < today()) return { label: "Overdue", tone: "red" };
  if (open < total) return { label: "Partly Paid", tone: "blue" };
  return { label: "Unpaid", tone: "amber" };
}

export function badgeFor(kind: DocKind, r: Row): Badge {
  const life = lifecycle(String(r.status));
  if (life) return life;
  if ((kind === "purchase_order" || kind === "sales_order") && r.closed) return { label: "Closed", tone: "gray" };
  switch (kind) {
    case "purchase_order":
      return progressBadge(n(r.done_qty), n(r.total_qty), ["To Receive", "Partly Received", "Received"]);
    case "sales_order":
      return salesOrderBadge(r);
    case "grn":
      return progressBadge(n(r.done_qty), n(r.total_qty), ["To Bill", "Partly Billed", "Billed"]);
    case "receipt":
      return { label: "Received", tone: "green" };
    case "sales_return": {
      // A submitted return is accepted: the customer is credited. What happened to the goods is its own column.
      return { label: "Credit issued", tone: "green" };
    }
    case "sales_invoice": {
      // Nothing received yet = "Pending" (the delivery man records what the shop pays).
      const b = payBadge(n(r.total), n(r.open), (r.due_date as string) ?? null);
      return b.label === "Unpaid" ? { ...b, label: "Pending" } : b;
    }
    case "purchase_bill":
      return payBadge(n(r.total), n(r.open), (r.due_date as string) ?? null);
    default:
      return { label: "Submitted", tone: "green" };
  }
}

// ───────────────────────── lists ─────────────────────────

const LIST_SQL: Record<DocKind, SQL> = {
  sales_order: sql`SELECT d.id, c.id AS party_id, d.salesperson_id AS rep_id, d.no, d.date::text, d.status, d.closed, d.total, c.name AS party, sp.name AS extra,
      d.loc_type, d.lat, d.lng, d.loc_accuracy_m, d.loc_captured_at, d.loc_text, d.loc_flag,
      ${soProgressSql(sql`d.id`)}
    FROM sales_orders d JOIN customers c ON c.id = d.customer_id LEFT JOIN salespersons sp ON sp.id = d.salesperson_id`,
  sales_invoice: sql`SELECT d.id, d.so_id, c.id AS party_id, d.salesperson_id AS rep_id, d.no, d.date::text, d.status, d.total, d.due_date::text, d.paid_now, d.paid_method, c.name AS party, sp.name AS extra,
      (SELECT coalesce(sum(amount),0) FROM party_ledger WHERE against_type='sales_invoice' AND against_id=d.id) AS open,
      (d.delivered_at IS NOT NULL) AS delivered,
      ${toReceiveSql(sql`d.id`)} AS to_receive,
      (SELECT u.name FROM deliveries x JOIN users u ON u.id = x.assigned_to WHERE x.invoice_id = d.id AND x.status IN ('delivered', 'partial') ORDER BY x.id DESC LIMIT 1) AS col_man,
      (SELECT x.status FROM deliveries x WHERE x.invoice_id = d.id AND x.status <> 'cancelled' ORDER BY x.id DESC LIMIT 1) AS del_status,
      (SELECT u.name FROM users u WHERE u.id = (SELECT x.assigned_to FROM deliveries x WHERE x.invoice_id = d.id AND x.status IN ('assigned', 'out') ORDER BY x.id DESC LIMIT 1)) AS del_man
    FROM sales_invoices d JOIN customers c ON c.id = d.customer_id LEFT JOIN salespersons sp ON sp.id = d.salesperson_id`,
  sales_return: sql`SELECT d.id, c.id AS party_id, d.no, d.date::text, d.status, d.total, c.name AS party, i.no AS extra, d.reason AS return_reason,
      (SELECT string_agg(rl.qty || ' × ' || it.name, ', ' ORDER BY rl.id) FROM return_lines rl JOIN items it ON it.id = rl.item_id WHERE rl.return_id = d.id) AS return_items,
      (SELECT count(*)::int FROM return_lines rl WHERE rl.return_id = d.id AND rl.condition = 'good') AS good_lines,
      (SELECT count(*)::int FROM return_lines rl WHERE rl.return_id = d.id AND rl.condition = 'damaged') AS damaged_lines
    FROM sales_returns d JOIN customers c ON c.id = d.customer_id JOIN sales_invoices i ON i.id = d.invoice_id`,
  receipt: sql`SELECT d.id, c.id AS party_id, d.salesperson_id AS rep_id, d.no, d.date::text, d.status, d.amount AS total, c.name AS party, d.method AS extra,
      d.reference AS receipt_ref, sp.name AS receipt_by,
      (SELECT json_agg(json_build_object('id', i.id, 'no', i.no, 'amount', a.amount) ORDER BY a.id) FROM receipt_allocations a JOIN sales_invoices i ON i.id = a.invoice_id WHERE a.receipt_id = d.id) AS against_json
    FROM receipts d JOIN customers c ON c.id = d.customer_id LEFT JOIN salespersons sp ON sp.id = d.salesperson_id`,
  purchase_order: sql`SELECT d.id, s.id AS party_id, d.no, d.date::text, d.status, d.closed, d.total, s.name AS party, w.name AS extra,
      (SELECT sum(qty) FROM po_lines WHERE po_id = d.id) AS total_qty, (SELECT sum(least(received_qty, qty)) FROM po_lines WHERE po_id = d.id) AS done_qty,
      (SELECT coalesce(sum(greatest(qty - received_qty, 0) * rate * (1 - disc_pct / 100)), 0) FROM po_lines WHERE po_id = d.id) AS pending_amt
    FROM purchase_orders d JOIN suppliers s ON s.id = d.supplier_id JOIN warehouses w ON w.id = d.warehouse_id`,
  grn: sql`SELECT d.id, s.id AS party_id, d.no, d.date::text, d.status, d.total, s.name AS party, w.name AS extra,
      (SELECT sum(qty) FROM grn_lines WHERE grn_id = d.id) AS total_qty, (SELECT sum(least(billed_qty, qty)) FROM grn_lines WHERE grn_id = d.id) AS done_qty,
      (SELECT coalesce(sum(greatest(qty - billed_qty, 0) * rate * (1 - disc_pct / 100)), 0) FROM grn_lines WHERE grn_id = d.id) AS pending_amt
    FROM grns d JOIN suppliers s ON s.id = d.supplier_id JOIN warehouses w ON w.id = d.warehouse_id`,
  purchase_bill: sql`SELECT d.id, s.id AS party_id, d.no, d.date::text, d.status, d.total, d.due_date::text, s.name AS party, d.supplier_bill_no AS extra,
      (SELECT coalesce(sum(amount),0) FROM party_ledger WHERE against_type='purchase_bill' AND against_id=d.id) AS open
    FROM purchase_bills d JOIN suppliers s ON s.id = d.supplier_id`,
  supplier_payment: sql`SELECT d.id, s.id AS party_id, d.no, d.date::text, d.status, d.amount AS total, s.name AS party, d.method AS extra
    FROM supplier_payments d JOIN suppliers s ON s.id = d.supplier_id`,
  stock_transfer: sql`SELECT d.id, d.no, d.date::text, d.status, NULL AS total, f.name || ' → ' || t.name AS party, NULL AS extra
    FROM stock_transfers d JOIN warehouses f ON f.id = d.from_warehouse_id JOIN warehouses t ON t.id = d.to_warehouse_id`,
  stock_adjustment: sql`SELECT d.id, w.id AS party_id, d.no, d.date::text, d.status, NULL AS total, w.name AS party, d.reason AS extra
    FROM stock_adjustments d JOIN warehouses w ON w.id = d.warehouse_id`,
};

export async function listDocs(kind: DocKind) {
  const rows = await q(sql`SELECT x.*, (SELECT count(*)::int FROM attachments a WHERE a.doc_kind = ${kind} AND a.doc_id = x.id) AS files
    FROM (${LIST_SQL[kind]}) x ORDER BY x.id DESC`);
  // Submitted returns, so invoices and orders can show "something came back" with a link.
  const returnsByInvoice = new Map<number, { id: number; no: string; total: number }[]>();
  const returnsBySo = new Map<number, { id: number; no: string; total: number }[]>();
  if (kind === "sales_invoice" || kind === "sales_order") {
    const rets = await q(sql`SELECT sr.id, sr.no, sr.total, sr.invoice_id, i.so_id FROM sales_returns sr JOIN sales_invoices i ON i.id = sr.invoice_id
      WHERE sr.status = 'submitted' ORDER BY sr.id`);
    for (const x of rets) {
      const item = { id: Number(x.id), no: String(x.no), total: n(x.total) };
      returnsByInvoice.set(Number(x.invoice_id), [...(returnsByInvoice.get(Number(x.invoice_id)) ?? []), item]);
      if (x.so_id !== null) returnsBySo.set(Number(x.so_id), [...(returnsBySo.get(Number(x.so_id)) ?? []), item]);
    }
  }
  return rows.map((r) => ({
    id: Number(r.id),
    no: String(r.no),
    date: String(r.date),
    party: String(r.party ?? ""),
    soId: r.so_id === undefined || r.so_id === null ? null : Number(r.so_id),
    partyId: r.party_id === undefined || r.party_id === null ? null : Number(r.party_id),
    repId: r.rep_id === undefined || r.rep_id === null ? null : Number(r.rep_id),
    extra: (r.extra as string | null) ?? null,
    total: r.total === null || r.total === undefined ? null : n(r.total),
    open: r.open === undefined ? null : n(r.open),
    status: String(r.status),
    closed: Boolean(r.closed),
    dueDate: (r.due_date as string | null | undefined) ?? null,
    totalQty: r.total_qty === undefined ? null : n(r.total_qty),
    doneQty: r.done_qty === undefined ? null : n(r.done_qty),
    /** Sales orders only: qty already on an invoice (what "Create Invoice" still has to cover). */
    invoicedQty: r.invoiced_total === undefined ? null : n(r.invoiced_total),
    pendingAmt: r.pending_amt === undefined ? null : n(r.pending_amt),
    files: Number(r.files ?? 0),
    badge: badgeFor(kind, r),
    /** Submitted sales returns against this invoice / order. */
    returns: (kind === "sales_invoice" ? returnsByInvoice : kind === "sales_order" ? returnsBySo : new Map<number, { id: number; no: string; total: number }[]>()).get(Number(r.id)) ?? [],
    /** Sales returns only: what came back, why, and where the goods went. */
    /** Receipts only: reference no., who collected, and the invoices it paid (none = money on account). */
    receiptRef: (r.receipt_ref as string | null | undefined) ?? null,
    /** Sales orders booked by a salesperson: gps / manual location, and why it looks wrong (if it does). */
    locType: (r.loc_type as "gps" | "manual" | null | undefined) ?? null,
    locFlag: (r.loc_flag as string | null | undefined) ?? null,
    receiptBy: (r.receipt_by as string | null | undefined) ?? null,
    against: ((r.against_json as { id: number; no: string; amount: number }[] | null | undefined) ?? []).map((a) => ({ id: Number(a.id), no: String(a.no), amount: Number(a.amount) })),
    returnItems: (r.return_items as string | null | undefined) ?? null,
    returnReason: (r.return_reason as string | null | undefined) ?? null,
    returnStock: r.good_lines === undefined ? null : n(r.good_lines) > 0 && n(r.damaged_lines) > 0 ? "mixed" : n(r.damaged_lines) > 0 ? "damaged" : "good",
    /** Sales invoices only: has the goods reached the shop, and who has them now. */
    toReceive: r.to_receive === undefined ? 0 : n(r.to_receive),
    collectedBy: (r.col_man as string | null | undefined) ?? null,
    delivery:
      r.delivered === undefined
        ? null
        : { state: invoiceDelivery(Boolean(r.delivered), (r.del_status as string | null) ?? null), man: (r.del_man as string | null) ?? null },
  }));
}

/** Doc no, party and total of one document (for the activity log). No `connection()`: safe inside actions. */
export async function docBrief(kind: DocKind, id: number): Promise<{ no: string; party: string | null; total: number | null } | null> {
  const [r] = (await db.execute(sql`SELECT x.no, x.party, x.total FROM (${LIST_SQL[kind]}) x WHERE x.id = ${id}`)).rows as Row[];
  if (!r) return null;
  return { no: String(r.no), party: (r.party as string | null) ?? null, total: r.total === null || r.total === undefined ? null : n(r.total) };
}

// ───────────────────────── single document ─────────────────────────

export type DocLine = Record<string, unknown> & { item_name?: string; pcs_per_carton?: number };
const HEAD_TABLE: Partial<Record<DocKind, string>> = {
  sales_order: "sales_orders",
  sales_invoice: "sales_invoices",
  purchase_order: "purchase_orders",
  grn: "grns",
  purchase_bill: "purchase_bills",
};

export type Related = { kind: DocKind; id: number; no: string; status: string };

export async function getDoc(kind: DocKind, id: number) {
  const [head] = await q(sql`SELECT * FROM (${LIST_SQL[kind]}) x WHERE x.id = ${id}`);
  if (!head) return null;
  // Custom columns (values + what the money ones came to) of documents that have them.
  const headTable = HEAD_TABLE[kind];
  if (headTable) {
    const [x] = await q(sql`SELECT custom, charges FROM ${sql.identifier(headTable)} WHERE id = ${id}`);
    Object.assign(head, { custom: x?.custom ?? {}, charges: x?.charges ?? [] });
  }
  let lines: DocLine[] = [];
  let related: Related[] = [];
  let allocations: Row[] = [];
  const itemCols = sql`it.name AS item_name, it.code AS item_code, it.generic_name, it.pcs_per_carton, it.has_batch`;
  /** "B-123 (exp 2027-03-31)": the batch no. with its expiry, from the batch row or (drafts) the line itself. */
  const batchWithExpiry = sql`CASE WHEN coalesce(b.batch_no, l.batch_no) IS NULL THEN NULL
      ELSE coalesce(b.batch_no, l.batch_no) || coalesce(' (exp ' || to_char(coalesce(b.expiry_date, l.expiry_date), 'MM/YYYY') || ')', '') END AS batch`;
  /** Same, for lines that only point at a batch row. */
  const batchRowWithExpiry = sql`CASE WHEN b.batch_no IS NULL THEN NULL
      ELSE b.batch_no || coalesce(' (exp ' || to_char(b.expiry_date, 'MM/YYYY') || ')', '') END AS batch`;

  switch (kind) {
    case "purchase_order":
      lines = await q(sql`SELECT l.*, ${itemCols},
          coalesce((SELECT sum(gl.free_qty) FROM grn_lines gl JOIN grns g ON g.id = gl.grn_id WHERE gl.po_line_id = l.id AND g.status = 'submitted'), 0) AS free_received,
          (SELECT string_agg(DISTINCT gb.batch_no || coalesce(' (exp ' || to_char(gb.expiry_date, 'MM/YYYY') || ')', ''), ', ')
             FROM grn_lines gl JOIN grns g ON g.id = gl.grn_id JOIN batches gb ON gb.id = gl.batch_id
             WHERE gl.po_line_id = l.id AND g.status = 'submitted') AS batch
        FROM po_lines l JOIN items it ON it.id = l.item_id WHERE l.po_id = ${id} ORDER BY l.id`);
      related = await q(sql`SELECT 'grn' AS kind, id, no, status FROM grns WHERE po_id = ${id} ORDER BY id`);
      break;
    case "grn":
      lines = await q(sql`SELECT l.*, ${itemCols}, ${batchWithExpiry},
          coalesce(b.batch_no, l.batch_no) AS batch_print, to_char(coalesce(b.expiry_date, l.expiry_date), 'MM/YYYY') AS expiry_print
        FROM grn_lines l JOIN items it ON it.id = l.item_id
        LEFT JOIN batches b ON b.id = l.batch_id WHERE l.grn_id = ${id} ORDER BY l.id`);
      related = await q(sql`
        SELECT 'purchase_order' AS kind, p.id, p.no, p.status FROM grns g JOIN purchase_orders p ON p.id = g.po_id WHERE g.id = ${id}
        UNION ALL SELECT 'purchase_bill', id, no, status FROM purchase_bills WHERE grn_id = ${id}`);
      break;
    case "purchase_bill":
      lines = await q(sql`SELECT l.*, ${itemCols},
          CASE WHEN coalesce(b.batch_no, gl.batch_no) IS NULL THEN NULL
            ELSE coalesce(b.batch_no, gl.batch_no) || coalesce(' (exp ' || to_char(coalesce(b.expiry_date, gl.expiry_date), 'MM/YYYY') || ')', '') END AS batch
        FROM bill_lines l JOIN items it ON it.id = l.item_id
        LEFT JOIN grn_lines gl ON gl.id = l.grn_line_id LEFT JOIN batches b ON b.id = gl.batch_id
        WHERE l.bill_id = ${id} ORDER BY l.id`);
      related = await q(sql`
        SELECT 'grn' AS kind, g.id, g.no, g.status FROM purchase_bills b JOIN grns g ON g.id = b.grn_id WHERE b.id = ${id}
        UNION ALL SELECT 'supplier_payment', p.id, p.no, p.status FROM supplier_payment_allocations a
          JOIN supplier_payments p ON p.id = a.payment_id WHERE a.bill_id = ${id}`);
      break;
    case "supplier_payment":
      allocations = await q(sql`SELECT a.amount, b.id AS doc_id, b.no FROM supplier_payment_allocations a
        JOIN purchase_bills b ON b.id = a.bill_id WHERE a.payment_id = ${id} ORDER BY a.id`);
      break;
    case "sales_order":
      lines = await q(sql`SELECT l.*, ${itemCols}, ${batchRowWithExpiry} FROM so_lines l JOIN items it ON it.id = l.item_id
        LEFT JOIN batches b ON b.id = l.batch_id WHERE l.so_id = ${id} ORDER BY l.id`);
      related = await q(sql`SELECT 'sales_invoice' AS kind, id, no, status FROM sales_invoices WHERE so_id = ${id} ORDER BY id`);
      break;
    case "sales_invoice":
      lines = await q(sql`SELECT l.*, ${itemCols},
          (SELECT string_agg(coalesce(b.batch_no, '') || CASE WHEN b.expiry_date IS NOT NULL THEN ' (exp ' || to_char(b.expiry_date, 'MM/YYYY') || ')' ELSE '' END
             || ' × ' || a.qty, ', ') FROM invoice_line_allocations a LEFT JOIN batches b ON b.id = a.batch_id
             WHERE a.invoice_line_id = l.id AND a.batch_id IS NOT NULL) AS allocated_batch,
          pb.batch_no || coalesce(' (exp ' || to_char(pb.expiry_date, 'MM/YYYY') || ')', '') AS picked_batch
        FROM invoice_lines l JOIN items it ON it.id = l.item_id LEFT JOIN batches pb ON pb.id = l.batch_id
        WHERE l.invoice_id = ${id} ORDER BY l.id`);
      // Submitted: the batches it left from. Draft: the batch picked for it, if any.
      lines = lines.map((l) => ({ ...l, batch: l.allocated_batch ?? l.picked_batch ?? null }));
      related = await q(sql`
        SELECT 'sales_order' AS kind, s.id, s.no, s.status FROM sales_invoices i JOIN sales_orders s ON s.id = i.so_id WHERE i.id = ${id}
        UNION ALL SELECT 'sales_return', id, no, status FROM sales_returns WHERE invoice_id = ${id}
        UNION ALL SELECT 'receipt', r.id, r.no, r.status FROM receipt_allocations a JOIN receipts r ON r.id = a.receipt_id WHERE a.invoice_id = ${id}`);
      break;
    case "sales_return":
      lines = await q(sql`SELECT l.*, ${itemCols} FROM return_lines l JOIN items it ON it.id = l.item_id WHERE l.return_id = ${id} ORDER BY l.id`);
      related = await q(sql`SELECT 'sales_invoice' AS kind, i.id, i.no, i.status FROM sales_returns r JOIN sales_invoices i ON i.id = r.invoice_id WHERE r.id = ${id}`);
      break;
    case "receipt":
      allocations = await q(sql`SELECT a.amount, i.id AS doc_id, i.no FROM receipt_allocations a
        JOIN sales_invoices i ON i.id = a.invoice_id WHERE a.receipt_id = ${id} ORDER BY a.id`);
      break;
    case "stock_transfer":
      lines = await q(sql`SELECT l.*, ${itemCols}, ${batchRowWithExpiry} FROM transfer_lines l JOIN items it ON it.id = l.item_id
        LEFT JOIN batches b ON b.id = l.batch_id WHERE l.transfer_id = ${id} ORDER BY l.id`);
      break;
    case "stock_adjustment":
      lines = await q(sql`SELECT l.*, l.qty_change AS qty, ${itemCols}, ${batchWithExpiry} FROM adjustment_lines l
        JOIN items it ON it.id = l.item_id LEFT JOIN batches b ON b.id = l.batch_id WHERE l.adjustment_id = ${id} ORDER BY l.id`);
      break;
  }

  const full = await q(sql`SELECT * FROM ${sql.raw(TABLE_OF[kind])} WHERE id = ${id}`);
  return {
    head: { ...full[0], ...head, badge: badgeFor(kind, head) } as Row & { id: number; no: string; status: string; badge: Badge },
    lines,
    related: related.map((r) => ({ ...r, id: Number(r.id) })),
    allocations,
  };
}

const TABLE_OF: Record<DocKind, string> = {
  sales_order: "sales_orders",
  sales_invoice: "sales_invoices",
  sales_return: "sales_returns",
  receipt: "receipts",
  purchase_order: "purchase_orders",
  grn: "grns",
  purchase_bill: "purchase_bills",
  supplier_payment: "supplier_payments",
  stock_transfer: "stock_transfers",
  stock_adjustment: "stock_adjustments",
};

// ───────────────────────── form data ─────────────────────────

/** Name, owner, phone and address of a customer (for the printed invoice). */
export async function customerContact(id: number) {
  const [c] = await q(sql`SELECT name, owner_name, phone, address FROM customers WHERE id = ${id}`);
  return c
    ? { name: String(c.name), owner: (c.owner_name as string | null) ?? null, phone: (c.phone as string | null) ?? null, address: (c.address as string | null) ?? null }
    : null;
}

/** The supplier these items were last received or ordered from (newest first), as a form value. */
export async function lastSupplierOf(itemIds: number[]): Promise<string | undefined> {
  const ids = itemIds.filter((i) => Number.isInteger(i) && i > 0);
  if (!ids.length) return undefined;
  const list = sql.join(ids.map((i) => sql`${i}`), sql`, `);
  const [r] = await q<{ supplier_id: number }>(sql`
    SELECT supplier_id FROM (
      SELECT g.supplier_id, g.date, g.id FROM grns g JOIN grn_lines gl ON gl.grn_id = g.id
        WHERE g.status = 'submitted' AND gl.item_id IN (${list})
      UNION ALL
      SELECT p.supplier_id, p.date, p.id FROM purchase_orders p JOIN po_lines pl ON pl.po_id = p.id
        WHERE p.status = 'submitted' AND pl.item_id IN (${list})
    ) x ORDER BY date DESC, id DESC LIMIT 1`);
  return r ? String(r.supplier_id) : undefined;
}

export async function formOptions() {
  const [items, customers, suppliers, warehouses, salespersons, territories, stock, batches, customerTypes, allBatches] = await Promise.all([
    q<{ id: number; code: string; name: string; generic_name: string | null; pcs_per_carton: number; has_batch: boolean; buy_rate: string; sell_rate: string; sales_tax_pct: string; supplier_id: number | null }>(
      sql`SELECT id, code, name, generic_name, pcs_per_carton, has_batch, buy_rate, sell_rate, sales_tax_pct, supplier_id FROM items WHERE active ORDER BY name`,
    ),
    q<{ id: number; name: string; salesperson_id: number | null; credit_limit: string | null; credit_days: number; balance: string; awh_pct: string; customer_type: string | null }>(
      sql`SELECT c.id, c.name, ${shopRepIdSql()} AS salesperson_id, c.credit_limit, c.credit_days, c.awh_pct, c.customer_type,
            (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE party_type = 'customer' AND party_id = c.id) AS balance
          FROM customers c WHERE NOT c.blocked ORDER BY c.name`,
    ),
    q<{ id: number; name: string }>(sql`SELECT id, name FROM suppliers ORDER BY name`),
    q<{ id: number; name: string; kind: string }>(sql`SELECT id, name, kind FROM warehouses WHERE active ORDER BY kind, name`),
    q<{ id: number; name: string }>(sql`SELECT id, name FROM salespersons WHERE active AND 'salesperson' = ANY(roles) ORDER BY name`),
    q<{ id: number; name: string; parent_id: number | null }>(sql`SELECT id, name, parent_id FROM territories ORDER BY name`),
    q<{ item_id: number; warehouse_id: number; qty: number }>(sql`SELECT item_id, warehouse_id, qty FROM stock_balances WHERE qty <> 0`),
    q<{ id: number; item_id: number; warehouse_id: number; batch_no: string; expiry_date: string | null; qty: number; days_left: number | null }>(
      sql`SELECT b.id, bb.item_id, bb.warehouse_id, b.batch_no, b.expiry_date::text, bb.qty, (b.expiry_date - ${today()}::date) AS days_left
          FROM batch_balances bb JOIN batches b ON b.id = bb.batch_id WHERE bb.qty > 0 ORDER BY b.expiry_date NULLS LAST, b.id`,
    ),
    q<{ t: string }>(sql`SELECT customer_type AS t FROM customers WHERE customer_type IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC, 1`),
    q<{ id: number; item_id: number; batch_no: string; expiry_date: string | null }>(
      sql`SELECT id, item_id, batch_no, expiry_date::text FROM batches ORDER BY expiry_date NULLS LAST, id`,
    ),
  ]);
  return {
    items: items.map((i) => ({ ...i, buy_rate: n(i.buy_rate), sell_rate: n(i.sell_rate), sales_tax_pct: n(i.sales_tax_pct) })),
    customers: customers.map((c) => ({
      id: c.id,
      name: c.name,
      awh_pct: n(c.awh_pct),
      customer_type: c.customer_type,
      salesperson_id: c.salesperson_id,
      credit_limit: c.credit_limit === null ? null : n(c.credit_limit),
      credit_days: Number(c.credit_days),
      balance: n(c.balance),
    })),
    suppliers,
    warehouses,
    salespersons,
    territories,
    stock,
    customerTypes: customerTypes.map((r) => r.t),
    /** Every batch, stock or not (sales forms list the empty ones greyed out). */
    allBatches,
    batches: batches.map((b) => ({ ...b, qty: Number(b.qty), days_left: b.days_left === null ? null : Number(b.days_left) })),
  };
}
export type FormOptions = Awaited<ReturnType<typeof formOptions>>;

/** Lines + header to prefill a new document from its source document. */
export async function prefill(kind: DocKind, fromId: number) {
  switch (kind) {
    case "grn": {
      const [po] = await q(sql`SELECT * FROM purchase_orders WHERE id = ${fromId}`);
      if (!po) return null;
      const lines = await q(sql`SELECT pl.id AS po_line_id, pl.item_id, greatest(pl.qty - pl.received_qty, 0) AS qty, pl.rate, pl.disc_pct, pl.custom,
          greatest(pl.free_qty - coalesce((SELECT sum(gl.free_qty) FROM grn_lines gl JOIN grns g ON g.id = gl.grn_id
            WHERE gl.po_line_id = pl.id AND g.status = 'submitted'), 0), 0) AS free_qty
        FROM po_lines pl WHERE pl.po_id = ${fromId} ORDER BY pl.id`);
      return { header: { supplierId: po.supplier_id, poId: po.id, warehouseId: po.warehouse_id, sourceNo: po.no, custom: po.custom }, lines };
    }
    case "purchase_bill": {
      const [g] = await q(sql`SELECT * FROM grns WHERE id = ${fromId}`);
      if (!g) return null;
      // Free (scheme) pieces are never billed: only paid qty lines are offered.
      const lines = await q(sql`SELECT id AS grn_line_id, item_id, greatest(qty - billed_qty, 0) AS qty, rate, disc_pct, custom FROM grn_lines
        WHERE grn_id = ${fromId} AND qty > 0 ORDER BY id`);
      return { header: { supplierId: g.supplier_id, grnId: g.id, sourceNo: g.no, custom: g.custom }, lines };
    }
    case "sales_invoice": {
      const [so] = await q(sql`SELECT * FROM sales_orders WHERE id = ${fromId}`);
      if (!so) return null;
      const lines = await q(sql`SELECT sl.id AS so_line_id, sl.item_id, sl.batch_id, greatest(sl.qty - sl.invoiced_qty, 0) AS qty, sl.rate, sl.tp, sl.disc_pct, sl.tax_pct, sl.awh_pct, sl.custom,
          greatest(sl.bonus_qty - coalesce((SELECT sum(il.bonus_qty) FROM invoice_lines il JOIN sales_invoices i ON i.id = il.invoice_id
            WHERE il.so_line_id = sl.id AND i.status = 'submitted'), 0), 0) AS bonus_qty
        FROM so_lines sl WHERE sl.so_id = ${fromId} ORDER BY sl.id`);
      // Fixed header amounts (freight…) go on the order's first invoice only.
      const [{ billed }] = await q<{ billed: number }>(sql`SELECT count(*)::int AS billed FROM sales_invoices WHERE so_id = ${fromId} AND status = 'submitted'`);
      const hf = (await allFields()).filter((f) => f.scope === "header");
      const custom = Object.fromEntries(
        Object.entries((so.custom ?? {}) as Record<string, unknown>).filter(([id]) => {
          const f = hf.find((x) => String(x.id) === id);
          return f && !(Number(billed) > 0 && MONEY_ROLES.includes(f.role) && f.type !== "percent");
        }),
      );
      return {
        header: { customerId: so.customer_id, soId: so.id, warehouseId: so.warehouse_id, salespersonId: so.salesperson_id, sourceNo: so.no, custom },
        lines,
      };
    }
    case "sales_return": {
      const [inv] = await q(sql`SELECT * FROM sales_invoices WHERE id = ${fromId}`);
      if (!inv) return null;
      const lines = await q(sql`SELECT id AS invoice_line_id, item_id, greatest(qty - returned_qty, 0) AS max_qty, 0 AS qty, rate FROM invoice_lines WHERE invoice_id = ${fromId} ORDER BY id`);
      return { header: { customerId: inv.customer_id, invoiceId: inv.id, warehouseId: inv.warehouse_id, sourceNo: inv.no }, lines };
    }
    case "receipt": {
      const [inv] = await q(sql`SELECT i.*, (SELECT coalesce(sum(amount),0) FROM party_ledger WHERE against_type='sales_invoice' AND against_id=i.id) AS open
        FROM sales_invoices i WHERE id = ${fromId}`);
      if (!inv) return null;
      // Collected by = the delivery man who delivered it.
      const [man] = await q(sql`SELECT u.name, d.pay_method, d.pay_reference, ${toReceiveSql(sql`d.invoice_id`)} AS to_receive
        FROM deliveries d JOIN users u ON u.id = d.assigned_to
        WHERE d.invoice_id = ${fromId} AND d.status IN ('delivered', 'partial') ORDER BY d.id DESC LIMIT 1`);
      const collectorId = man ? await collectorSalespersonId(String(man.name)) : null;
      const open = n(inv.open);
      const taken = man ? Math.min(n(man.to_receive), open) : 0;
      return {
        header: {
          customerId: inv.customer_id,
          invoiceId: inv.id,
          amount: open,
          sourceNo: inv.no,
          salespersonId: collectorId,
          // What the delivery man took, if the office has not booked it yet.
          collected: taken > 0 ? taken : null,
          method: taken > 0 ? ((man.pay_method as string | null) ?? "cash") : null,
          reference: taken > 0 ? ((man.pay_reference as string | null) ?? "") : null,
        },
        lines: [],
      };
    }
    case "supplier_payment": {
      const [b] = await q(sql`SELECT b.*, (SELECT coalesce(sum(amount),0) FROM party_ledger WHERE against_type='purchase_bill' AND against_id=b.id) AS open
        FROM purchase_bills b WHERE id = ${fromId}`);
      if (!b) return null;
      return { header: { supplierId: b.supplier_id, billId: b.id, amount: n(b.open), sourceNo: b.no }, lines: [] };
    }
    default:
      return null;
  }
}
export type Prefill = NonNullable<Awaited<ReturnType<typeof prefill>>>;

// ───────────────────────── reports ─────────────────────────

export async function dashboard() {
  await connection();
  const d = today();
  const openInv = sql`(SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE against_type = 'sales_invoice' AND against_id = i.id)`;
  const openBill = sql`(SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE against_type = 'purchase_bill' AND against_id = b.id)`;
  const [daily, [k], [ar], aging, low, overdue, topSp, topItems, [todo]] = await Promise.all([
    // Sales and cash collected per day, last 30 days (days with nothing still appear).
    q(sql`SELECT g.day::date::text AS day,
        coalesce((SELECT sum(total) FROM sales_invoices WHERE status = 'submitted' AND date = g.day::date), 0) AS sales,
        coalesce((SELECT sum(amount) FROM receipts WHERE status = 'submitted' AND date = g.day::date), 0) AS collected
      FROM generate_series(${d}::date - 29, ${d}::date, interval '1 day') g(day) ORDER BY 1`),
    // Headline numbers. "Last month to date" = same number of days, for a fair comparison.
    q(sql`SELECT
        (SELECT coalesce(sum(total), 0) FROM sales_invoices WHERE status = 'submitted' AND date = ${d}) AS sales_today,
        (SELECT count(*)::int FROM sales_invoices WHERE status = 'submitted' AND date = ${d}) AS invoices_today,
        (SELECT coalesce(sum(total), 0) FROM sales_invoices WHERE status = 'submitted' AND date = ${d}::date - 1) AS sales_yesterday,
        (SELECT coalesce(sum(total), 0) FROM sales_invoices WHERE status = 'submitted' AND date >= date_trunc('month', ${d}::date) AND date <= ${d}) AS sales_month,
        (SELECT coalesce(sum(total - cost), 0) FROM sales_invoices WHERE status = 'submitted' AND date >= date_trunc('month', ${d}::date) AND date <= ${d}) AS margin_month,
        (SELECT coalesce(sum(total), 0) FROM sales_invoices WHERE status = 'submitted'
          AND date >= (date_trunc('month', ${d}::date) - interval '1 month')::date
          AND date <= (date_trunc('month', ${d}::date) - interval '1 month')::date + (${d}::date - date_trunc('month', ${d}::date)::date)) AS sales_last_mtd,
        (SELECT coalesce(sum(amount), 0) FROM receipts WHERE status = 'submitted' AND date = ${d}) AS collected_today,
        (SELECT coalesce(sum(amount), 0) FROM receipts WHERE status = 'submitted' AND date >= date_trunc('month', ${d}::date) AND date <= ${d}) AS collected_month,
        (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE party_type = 'supplier') AS payable,
        (SELECT coalesce(sum(${openBill}), 0) FROM purchase_bills b WHERE b.status = 'submitted' AND coalesce(b.due_date, b.date) <= ${d}::date + 7) AS payable_due,
        (SELECT coalesce(sum(value), 0) FROM stock_balances) AS stock_value`),
    q(sql`SELECT coalesce(sum(amount), 0) AS total FROM party_ledger WHERE party_type = 'customer'`),
    // Receivables by how late (open bills only).
    q(sql`SELECT
        coalesce(sum(o) FILTER (WHERE due IS NULL OR due >= ${d}::date), 0) AS not_due,
        coalesce(sum(o) FILTER (WHERE ${d}::date - due BETWEEN 1 AND 15), 0) AS d1_15,
        coalesce(sum(o) FILTER (WHERE ${d}::date - due BETWEEN 16 AND 30), 0) AS d16_30,
        coalesce(sum(o) FILTER (WHERE ${d}::date - due BETWEEN 31 AND 60), 0) AS d31_60,
        coalesce(sum(o) FILTER (WHERE ${d}::date - due > 60), 0) AS d60_plus
      FROM (SELECT i.due_date AS due, ${openInv} AS o FROM sales_invoices i WHERE i.status = 'submitted') x WHERE o > 0`),
    q(sql`SELECT it.id, it.name, it.code, it.pcs_per_carton, it.reorder_level, coalesce(sum(sb.qty),0)::int AS qty FROM items it
      LEFT JOIN stock_balances sb ON sb.item_id = it.id WHERE it.active AND it.reorder_level > 0
      GROUP BY it.id HAVING coalesce(sum(sb.qty),0) <= it.reorder_level ORDER BY coalesce(sum(sb.qty),0)::float / it.reorder_level, it.name LIMIT 6`),
    q(sql`SELECT i.id, i.no, c.id AS customer_id, c.name AS customer, (${d}::date - i.due_date) AS days, ${openInv} AS open FROM sales_invoices i
      JOIN customers c ON c.id = i.customer_id
      WHERE i.status = 'submitted' AND i.due_date < ${d} AND ${openInv} > 0 ORDER BY i.due_date LIMIT 6`),
    q(sql`SELECT sp.id, sp.name, coalesce(sum(i.total),0) AS total FROM sales_invoices i JOIN salespersons sp ON sp.id = i.salesperson_id
      WHERE i.status = 'submitted' AND i.date >= date_trunc('month', ${d}::date) GROUP BY sp.id, sp.name ORDER BY 3 DESC LIMIT 5`),
    q(sql`SELECT it.id, it.name, sum(l.amount) AS total, sum(l.qty)::int AS qty, it.pcs_per_carton FROM invoice_lines l
      JOIN sales_invoices i ON i.id = l.invoice_id JOIN items it ON it.id = l.item_id
      WHERE i.status = 'submitted' AND i.date >= date_trunc('month', ${d}::date) GROUP BY it.id ORDER BY 3 DESC LIMIT 5`),
    // Things waiting for someone.
    q(sql`SELECT
        (SELECT count(*)::int FROM sales_orders so WHERE so.status = 'submitted' AND NOT so.closed
          AND EXISTS (SELECT 1 FROM so_lines l WHERE l.so_id = so.id AND l.invoiced_qty < l.qty)) AS orders_to_deliver,
        (SELECT count(*)::int FROM purchase_orders p WHERE p.status = 'submitted' AND NOT p.closed
          AND EXISTS (SELECT 1 FROM po_lines l WHERE l.po_id = p.id AND l.received_qty < l.qty)) AS pos_to_receive,
        (SELECT count(*)::int FROM grns g WHERE g.status = 'submitted'
          AND EXISTS (SELECT 1 FROM grn_lines l WHERE l.grn_id = g.id AND l.billed_qty < l.qty)) AS grns_to_bill,
        (SELECT count(*)::int FROM purchase_bills b WHERE b.status = 'submitted' AND ${openBill} > 0 AND coalesce(b.due_date, b.date) <= ${d}::date + 7) AS bills_due,
        (SELECT count(*)::int FROM sales_invoices i WHERE i.status = 'submitted' AND i.due_date < ${d} AND ${openInv} > 0) AS invoices_overdue,
        (SELECT count(*)::int FROM batch_balances bb JOIN batches bt ON bt.id = bb.batch_id
          WHERE bb.qty > 0 AND bt.expiry_date IS NOT NULL AND bt.expiry_date <= ${d}::date + 30) AS batches_expiring,
        (SELECT count(*)::int FROM (SELECT it.id FROM items it LEFT JOIN stock_balances sb ON sb.item_id = it.id
          WHERE it.active AND it.reorder_level > 0 GROUP BY it.id HAVING coalesce(sum(sb.qty),0) <= it.reorder_level) z) AS low_items,
        (SELECT count(*)::int FROM customers c WHERE c.credit_limit IS NOT NULL AND c.credit_limit > 0
          AND (SELECT coalesce(sum(amount),0) FROM party_ledger WHERE party_type = 'customer' AND party_id = c.id) > c.credit_limit) AS over_limit,
        ((SELECT count(*) FROM sales_orders WHERE status = 'draft') + (SELECT count(*) FROM sales_invoices WHERE status = 'draft')
          + (SELECT count(*) FROM receipts WHERE status = 'draft') + (SELECT count(*) FROM purchase_orders WHERE status = 'draft')
          + (SELECT count(*) FROM grns WHERE status = 'draft') + (SELECT count(*) FROM purchase_bills WHERE status = 'draft')
          + (SELECT count(*) FROM supplier_payments WHERE status = 'draft') + (SELECT count(*) FROM sales_returns WHERE status = 'draft')
          + (SELECT count(*) FROM stock_transfers WHERE status = 'draft') + (SELECT count(*) FROM stock_adjustments WHERE status = 'draft'))::int AS drafts`),
  ]);
  const a = aging[0] ?? {};
  return {
    today: d,
    daily: daily.map((r) => ({ day: String(r.day), sales: n(r.sales), collected: n(r.collected) })),
    salesToday: n(k.sales_today),
    invoicesToday: Number(k.invoices_today),
    salesYesterday: n(k.sales_yesterday),
    salesMonth: n(k.sales_month),
    marginMonth: n(k.margin_month),
    salesLastMtd: n(k.sales_last_mtd),
    collectedToday: n(k.collected_today),
    collectedMonth: n(k.collected_month),
    receivable: n(ar.total),
    payable: n(k.payable),
    payableDue: n(k.payable_due),
    stockValue: n(k.stock_value),
    aging: { notDue: n(a.not_due), d1_15: n(a.d1_15), d16_30: n(a.d16_30), d31_60: n(a.d31_60), d60_plus: n(a.d60_plus) },
    low: low.map((r) => ({ id: Number(r.id), name: String(r.name), code: String(r.code), qty: Number(r.qty), ppc: Number(r.pcs_per_carton), reorder: Number(r.reorder_level) })),
    overdue: overdue.map((r) => ({ id: Number(r.id), no: String(r.no), customerId: Number(r.customer_id), customer: String(r.customer), days: Number(r.days), open: n(r.open) })),
    topSalespeople: topSp.map((r) => ({ id: Number(r.id), name: String(r.name), total: n(r.total) })),
    topItems: topItems.map((r) => ({ id: Number(r.id), name: String(r.name), total: n(r.total), qty: Number(r.qty), ppc: Number(r.pcs_per_carton) })),
    todo: {
      ordersToDeliver: Number(todo.orders_to_deliver),
      posToReceive: Number(todo.pos_to_receive),
      grnsToBill: Number(todo.grns_to_bill),
      billsDue: Number(todo.bills_due),
      invoicesOverdue: Number(todo.invoices_overdue),
      batchesExpiring: Number(todo.batches_expiring),
      lowItems: Number(todo.low_items),
      overLimit: Number(todo.over_limit),
      drafts: Number(todo.drafts),
    },
  };
}

export async function stockReport() {
  const rows = await q(sql`SELECT it.id, it.code, it.name, it.pcs_per_carton, it.reorder_level, w.id AS warehouse_id, w.name AS warehouse, w.kind AS place_kind, sb.qty, sb.value, sb.valuation_rate,
      coalesce((SELECT sum(greatest(sl.qty - sl.invoiced_qty, 0)) FROM so_lines sl JOIN sales_orders so ON so.id = sl.so_id
        WHERE sl.item_id = it.id AND so.warehouse_id = sb.warehouse_id AND so.status='submitted' AND NOT so.closed), 0)::int AS ordered_by_shops
    FROM stock_balances sb JOIN items it ON it.id = sb.item_id JOIN warehouses w ON w.id = sb.warehouse_id
    WHERE sb.qty <> 0 OR EXISTS (SELECT 1 FROM so_lines sl WHERE sl.item_id = it.id)
    ORDER BY it.name, w.name`);
  // Batches with stock (soonest expiry first), then batches with no stock anywhere (warehouse null, qty 0).
  const batches = await q(sql`SELECT * FROM (
      SELECT b.id AS batch_id, it.id AS item_id, it.code, it.generic_name, it.name AS item, it.pcs_per_carton, w.id AS warehouse_id, w.name AS warehouse,
        w.kind AS place_kind, b.batch_no, b.expiry_date::text, bb.qty, (b.expiry_date - ${today()}::date) AS days_left, 0 AS empty
      FROM batch_balances bb JOIN batches b ON b.id = bb.batch_id JOIN items it ON it.id = bb.item_id JOIN warehouses w ON w.id = bb.warehouse_id
      WHERE bb.qty > 0
      UNION ALL
      SELECT b.id, it.id, it.code, it.generic_name, it.name, it.pcs_per_carton, NULL, NULL, NULL, b.batch_no, b.expiry_date::text, 0,
        (b.expiry_date - ${today()}::date), 1
      FROM batches b JOIN items it ON it.id = b.item_id
      WHERE NOT EXISTS (SELECT 1 FROM batch_balances bb WHERE bb.batch_id = b.id AND bb.qty > 0)
    ) x ORDER BY empty, expiry_date NULLS LAST, item`);
  return { rows, batches };
}

export type StockLedgerFilter = {
  itemId?: number;
  warehouseId?: number;
  from?: string;
  to?: string;
  /** voucher type, e.g. "grn" */
  type?: string;
  dir?: "in" | "out";
  page?: number;
  pageSize?: number;
};

/**
 * Stock movements with their document no. and date.
 * `byType` totals use item / place / dates only, so chips and cards can show counts for every type.
 */
export async function stockLedgerReport(f: StockLedgerFilter = {}) {
  const pageSize = f.pageSize ?? 50;
  const page = Math.max(1, f.page ?? 1);
  const base: SQL[] = [sql`true`];
  if (f.itemId) base.push(sql`x.item_id = ${f.itemId}`);
  if (f.warehouseId) base.push(sql`x.warehouse_id = ${f.warehouseId}`);
  if (f.from) base.push(sql`x.doc_date::date >= ${f.from}::date`);
  if (f.to) base.push(sql`x.doc_date::date <= ${f.to}::date`);
  const rowsWhere = [...base];
  if (f.type) rowsWhere.push(sql`x.voucher_type = ${f.type}`);
  if (f.dir === "in") rowsWhere.push(sql`x.qty > 0`);
  if (f.dir === "out") rowsWhere.push(sql`x.qty < 0`);
  const x = sql`WITH x AS (
      SELECT sl.id, sl.posted_at, sl.item_id, sl.warehouse_id, it.name AS item, it.code, it.pcs_per_carton, w.name AS warehouse, w.kind AS place_kind,
        b.batch_no, sl.qty, sl.rate, sl.value_change, sl.qty_after, sl.valuation_rate_after, sl.voucher_type, sl.voucher_id, sl.reverses_id,
        coalesce(g.no, si.no, sr.no, st.no, sa.no) AS doc_no,
        coalesce(g.date, si.date, sr.date, st.date, sa.date, sl.posted_at::date)::text AS doc_date,
        coalesce(su.name, cu.name, cr.name) AS party
      FROM stock_ledger sl
      JOIN items it ON it.id = sl.item_id
      JOIN warehouses w ON w.id = sl.warehouse_id
      LEFT JOIN batches b ON b.id = sl.batch_id
      LEFT JOIN grns g ON sl.voucher_type = 'grn' AND g.id = sl.voucher_id
      LEFT JOIN suppliers su ON su.id = g.supplier_id
      LEFT JOIN sales_invoices si ON sl.voucher_type = 'sales_invoice' AND si.id = sl.voucher_id
      LEFT JOIN customers cu ON cu.id = si.customer_id
      LEFT JOIN sales_returns sr ON sl.voucher_type = 'sales_return' AND sr.id = sl.voucher_id
      LEFT JOIN customers cr ON cr.id = sr.customer_id
      LEFT JOIN stock_transfers st ON sl.voucher_type = 'stock_transfer' AND st.id = sl.voucher_id
      LEFT JOIN stock_adjustments sa ON sl.voucher_type = 'stock_adjustment' AND sa.id = sl.voucher_id
    )`;
  const [rows, [{ total }], byType, balance] = await Promise.all([
    q(sql`${x} SELECT * FROM x WHERE ${sql.join(rowsWhere, sql` AND `)} ORDER BY x.id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`),
    q<{ total: number }>(sql`${x} SELECT count(*)::int AS total FROM x WHERE ${sql.join(rowsWhere, sql` AND `)}`),
    q(sql`${x} SELECT x.voucher_type, count(*)::int AS moves,
        coalesce(sum(x.qty) FILTER (WHERE x.qty > 0), 0)::int AS in_qty, coalesce(sum(-x.qty) FILTER (WHERE x.qty < 0), 0)::int AS out_qty,
        coalesce(sum(x.value_change) FILTER (WHERE x.qty > 0), 0) AS in_value, coalesce(sum(-x.value_change) FILTER (WHERE x.qty < 0), 0) AS out_value
      FROM x WHERE ${sql.join(base, sql` AND `)} GROUP BY x.voucher_type`),
    f.itemId
      ? q(sql`SELECT coalesce(sum(qty), 0)::int AS qty, coalesce(sum(value), 0) AS value FROM stock_balances
          WHERE item_id = ${f.itemId} ${f.warehouseId ? sql`AND warehouse_id = ${f.warehouseId}` : sql``}`)
      : Promise.resolve([]),
  ]);
  return { rows, total: Number(total), page, pageSize, byType, balance: balance[0] ?? null };
}

export async function arAging() {
  const d = today();
  return q(sql`
    WITH open_items AS (
      SELECT pl.party_id, pl.against_type, pl.against_id, sum(pl.amount) AS open, min(pl.due_date) AS due
      FROM party_ledger pl WHERE pl.party_type = 'customer' GROUP BY 1, 2, 3 HAVING sum(pl.amount) <> 0
    )
    SELECT c.id, c.name, c.phone, c.territory_id, t.name AS territory, ${shopRepsSql()} AS salesperson,
      (SELECT array_agg(s2.id) FROM salespersons s2 WHERE 'salesperson' = ANY(s2.roles) AND ${coversShop(sql`s2.id`)}) AS rep_ids, c.credit_limit, c.blocked,
      sum(oi.open) AS total,
      max(CASE WHEN oi.open > 0 AND oi.due < ${d}::date THEN ${d}::date - oi.due END) AS days_late,
      sum(CASE WHEN oi.due IS NULL OR oi.due >= ${d}::date THEN oi.open ELSE 0 END) AS not_due,
      sum(CASE WHEN ${d}::date - oi.due BETWEEN 1 AND 15 THEN oi.open ELSE 0 END) AS d1_15,
      sum(CASE WHEN ${d}::date - oi.due BETWEEN 16 AND 30 THEN oi.open ELSE 0 END) AS d16_30,
      sum(CASE WHEN ${d}::date - oi.due BETWEEN 31 AND 60 THEN oi.open ELSE 0 END) AS d31_60,
      sum(CASE WHEN ${d}::date - oi.due > 60 THEN oi.open ELSE 0 END) AS d60_plus
    FROM open_items oi JOIN customers c ON c.id = oi.party_id
    LEFT JOIN territories t ON t.id = c.territory_id
    GROUP BY c.id, t.name ORDER BY total DESC`);
}

export type SalesFilter = { customerIds?: number[]; salespersonIds?: number[] };
/** " AND col IN (1, 2)" when the list has ids, else nothing. */
const inIds = (col: SQL, ids?: number[]) => (ids?.length ? sql` AND ${col} IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)})` : sql``);

/** Sales report: every invoice in the period with its shop, order, delivery, returns and payment state. */
export async function salesInvoicesReport(from: string, to: string, f: SalesFilter = {}) {
  const rows = await q(sql`
    SELECT i.id, i.no, i.date::text, i.status, i.total, i.cost, i.due_date::text, i.paid_now,
      c.id AS customer_id, c.name AS customer, sp.id AS salesperson_id, sp.name AS salesperson,
      so.id AS so_id, so.no AS so_no, so.date::text AS so_date,
      (SELECT count(*)::int FROM so_lines x WHERE x.so_id = so.id) AS so_items,
      (SELECT coalesce(sum(x.qty), 0)::int FROM so_lines x WHERE x.so_id = so.id) AS so_pcs,
      (SELECT count(*)::int FROM invoice_lines x WHERE x.invoice_id = i.id) AS inv_items,
      (SELECT coalesce(sum(x.qty), 0)::int FROM invoice_lines x WHERE x.invoice_id = i.id) AS inv_pcs,
      (i.delivered_at IS NOT NULL) AS delivered, i.delivered_at::date::text AS delivered_on,
      (SELECT x.status FROM deliveries x WHERE x.invoice_id = i.id AND x.status <> 'cancelled' ORDER BY x.id DESC LIMIT 1) AS del_status,
      (SELECT u.name FROM deliveries x JOIN users u ON u.id = x.assigned_to WHERE x.invoice_id = i.id AND x.status <> 'cancelled' ORDER BY x.id DESC LIMIT 1) AS del_man,
      coalesce((SELECT sum(r.total) FROM sales_returns r WHERE r.invoice_id = i.id AND r.status = 'submitted'), 0) AS returns,
      (SELECT count(*)::int FROM sales_returns r WHERE r.invoice_id = i.id AND r.status = 'submitted') AS return_count,
      (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE against_type = 'sales_invoice' AND against_id = i.id) AS open
    FROM sales_invoices i JOIN customers c ON c.id = i.customer_id
      LEFT JOIN salespersons sp ON sp.id = i.salesperson_id LEFT JOIN sales_orders so ON so.id = i.so_id
    WHERE i.status IN ('submitted', 'cancelled') AND i.date BETWEEN ${from}::date AND ${to}::date
      ${inIds(sql`i.customer_id`, f.customerIds)}${inIds(sql`i.salesperson_id`, f.salespersonIds)}
    ORDER BY i.date DESC, i.id DESC`);
  return rows;
}

/** Choices for the sales report's customer / salesperson filters. */
export async function salesReportChoices() {
  const [customers, salespersons] = await Promise.all([
    q<{ id: number; name: string }>(sql`SELECT id, name FROM customers ORDER BY name`),
    q<{ id: number; name: string }>(sql`SELECT id, name FROM salespersons WHERE 'salesperson' = ANY(roles) ORDER BY name`),
  ]);
  return { customers, salespersons };
}

export async function customerStatement(customerId: number) {
  await connection();
  const [cust] = await q(sql`SELECT c.*, t.name AS territory, ${shopRepsSql()} AS salesperson FROM customers c
    LEFT JOIN territories t ON t.id = c.territory_id WHERE c.id = ${customerId}`);
  if (!cust) return null;
  const entries = await q(sql`
    SELECT pl.id, pl.date::text, pl.voucher_type, pl.voucher_id, pl.amount, pl.reverses_id,
      CASE pl.voucher_type WHEN 'sales_invoice' THEN (SELECT no FROM sales_invoices WHERE id = pl.voucher_id)
        WHEN 'receipt' THEN (SELECT no FROM receipts WHERE id = pl.voucher_id)
        WHEN 'sales_return' THEN (SELECT no FROM sales_returns WHERE id = pl.voucher_id) END AS voucher_no,
      sum(pl.amount) OVER (ORDER BY pl.id) AS running
    FROM party_ledger pl WHERE pl.party_type = 'customer' AND pl.party_id = ${customerId} ORDER BY pl.id`);
  const credit = await creditStatus(db, customerId);
  return { customer: cust, entries, credit };
}

/**
 * Credit ledger (khata) for one customer: one row per document, running balance,
 * open bills with what was paid against each, and ageing of what is still owed.
 * Positive amounts = customer owes more (bills); negative = paid / returned.
 */
export async function customerLedger(customerId: number) {
  await connection();
  const d = today();
  const [cust] = await q(sql`SELECT c.*, t.name AS territory, ${shopRepsSql()} AS salesperson FROM customers c
    LEFT JOIN territories t ON t.id = c.territory_id WHERE c.id = ${customerId}`);
  if (!cust) return null;
  const [entries, bills, credit] = await Promise.all([
    q(sql`
      WITH g AS (
        SELECT pl.voucher_type, pl.voucher_id, (pl.reverses_id IS NOT NULL) AS is_reversal, min(pl.id) AS first_id, min(pl.date)::text AS date,
          sum(pl.amount) AS amount,
          array_remove(array_agg(DISTINCT CASE WHEN pl.against_type = 'sales_invoice' AND NOT (pl.voucher_type = 'sales_invoice' AND pl.voucher_id = pl.against_id)
            THEN pl.against_id END), NULL) AS against_ids
        FROM party_ledger pl WHERE pl.party_type = 'customer' AND pl.party_id = ${customerId}
        GROUP BY 1, 2, 3
      )
      SELECT g.voucher_type, g.voucher_id, g.is_reversal, g.first_id, g.date, g.amount,
        sum(g.amount) OVER (ORDER BY g.first_id) AS running,
        CASE g.voucher_type WHEN 'sales_invoice' THEN si.no WHEN 'receipt' THEN r.no WHEN 'sales_return' THEN sr.no END AS no,
        si.due_date::text AS due_date, r.method, r.reference, rsi.no AS return_for,
        (SELECT string_agg(x.no, ', ' ORDER BY x.no) FROM sales_invoices x WHERE x.id = ANY(g.against_ids)) AS applied_to
      FROM g
      LEFT JOIN sales_invoices si ON g.voucher_type = 'sales_invoice' AND si.id = g.voucher_id
      LEFT JOIN receipts r ON g.voucher_type = 'receipt' AND r.id = g.voucher_id
      LEFT JOIN sales_returns sr ON g.voucher_type = 'sales_return' AND sr.id = g.voucher_id
      LEFT JOIN sales_invoices rsi ON rsi.id = sr.invoice_id
      ORDER BY g.first_id`),
    q(sql`SELECT i.id, i.no, i.date::text, i.due_date::text, i.total, x.open, (${d}::date - i.due_date) AS days_late
      FROM sales_invoices i
      JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS open FROM party_ledger WHERE against_type = 'sales_invoice' AND against_id = i.id) x ON true
      WHERE i.customer_id = ${customerId} AND i.status = 'submitted' AND x.open > 0
      ORDER BY i.due_date NULLS LAST, i.id`),
    creditStatus(db, customerId),
  ]);
  return {
    customer: cust,
    credit,
    entries: entries.map((e) => ({
      key: `${String(e.voucher_type)}-${String(e.voucher_id)}-${e.is_reversal ? "r" : "o"}`,
      type: String(e.voucher_type),
      id: Number(e.voucher_id),
      no: String(e.no ?? ""),
      date: String(e.date),
      amount: n(e.amount),
      running: n(e.running),
      reversal: Boolean(e.is_reversal),
      dueDate: (e.due_date as string | null) ?? null,
      method: (e.method as string | null) ?? null,
      reference: (e.reference as string | null) ?? null,
      returnFor: (e.return_for as string | null) ?? null,
      appliedTo: (e.applied_to as string | null) ?? null,
    })),
    bills: bills.map((b) => ({
      id: Number(b.id),
      no: String(b.no),
      date: String(b.date),
      dueDate: (b.due_date as string | null) ?? null,
      total: n(b.total),
      open: n(b.open),
      daysLate: b.days_late === null ? null : Number(b.days_late),
    })),
  };
}

/**
 * Free goods given by suppliers under schemes: what was received free on each GRN,
 * and what was promised on open purchase orders but not received yet.
 */
export async function freeGoodsReport() {
  await connection();
  const [received, pending] = await Promise.all([
    q(sql`SELECT gl.id, g.id AS grn_id, g.no AS grn_no, g.date::text, p.id AS po_id, p.no AS po_no, s.id AS supplier_id, s.name AS supplier,
        it.id AS item_id, it.code, it.name AS item, it.pcs_per_carton, it.sell_rate, w.name AS warehouse, b.batch_no,
        gl.qty, gl.free_qty, gl.rate, gl.amount
      FROM grn_lines gl JOIN grns g ON g.id = gl.grn_id JOIN suppliers s ON s.id = g.supplier_id JOIN items it ON it.id = gl.item_id
      JOIN warehouses w ON w.id = g.warehouse_id LEFT JOIN purchase_orders p ON p.id = g.po_id LEFT JOIN batches b ON b.id = gl.batch_id
      WHERE gl.free_qty > 0 AND g.status = 'submitted'
      ORDER BY g.date DESC, g.id DESC, gl.id`),
    q(sql`SELECT pl.id, p.id AS po_id, p.no AS po_no, p.date::text, s.name AS supplier, it.name AS item, it.code, it.pcs_per_carton, pl.rate,
        pl.free_qty, coalesce((SELECT sum(gl.free_qty) FROM grn_lines gl JOIN grns g ON g.id = gl.grn_id
          WHERE gl.po_line_id = pl.id AND g.status = 'submitted'), 0)::int AS free_received
      FROM po_lines pl JOIN purchase_orders p ON p.id = pl.po_id JOIN suppliers s ON s.id = p.supplier_id JOIN items it ON it.id = pl.item_id
      WHERE pl.free_qty > 0 AND p.status = 'submitted' AND NOT p.closed
      ORDER BY p.date, p.id, pl.id`),
  ]);
  return {
    received: received.map((r) => ({
      id: Number(r.id),
      grnId: Number(r.grn_id),
      grnNo: String(r.grn_no),
      date: String(r.date),
      poId: r.po_id === null ? null : Number(r.po_id),
      poNo: (r.po_no as string | null) ?? null,
      supplierId: Number(r.supplier_id),
      supplier: String(r.supplier),
      itemId: Number(r.item_id),
      code: String(r.code),
      item: String(r.item),
      ppc: Number(r.pcs_per_carton) || 1,
      sellRate: n(r.sell_rate),
      warehouse: String(r.warehouse),
      batch: (r.batch_no as string | null) ?? null,
      paidQty: Number(r.qty),
      freeQty: Number(r.free_qty),
      rate: n(r.rate),
      amount: n(r.amount),
    })),
    pending: pending
      .map((r) => ({
        id: Number(r.id),
        poId: Number(r.po_id),
        poNo: String(r.po_no),
        date: String(r.date),
        supplier: String(r.supplier),
        item: String(r.item),
        code: String(r.code),
        ppc: Number(r.pcs_per_carton) || 1,
        rate: n(r.rate),
        promised: Number(r.free_qty),
        received: Number(r.free_received),
      }))
      .filter((r) => r.promised > r.received),
  };
}

export async function mastersList(kind: string) {
  switch (kind) {
    case "customers":
      return q(sql`SELECT c.*, t.name AS territory, t.parent_id AS territory_parent_id, pt.name AS city, ${shopRepsSql()} AS salesperson,
          (SELECT array_agg(s2.id) FROM salespersons s2 WHERE 'salesperson' = ANY(s2.roles) AND ${coversShop(sql`s2.id`)}) AS rep_ids,
          (SELECT coalesce(sum(amount),0) FROM party_ledger WHERE party_type='customer' AND party_id=c.id) AS balance,
          od.overdue, od.days_late,
          (SELECT max(i.date)::text FROM sales_invoices i WHERE i.customer_id = c.id AND i.status = 'submitted') AS last_sale
        FROM customers c LEFT JOIN territories t ON t.id = c.territory_id LEFT JOIN territories pt ON pt.id = t.parent_id
        LEFT JOIN LATERAL (
          SELECT coalesce(sum(o.open), 0) AS overdue, max(current_date - i.due_date) AS days_late
          FROM sales_invoices i
          JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS open FROM party_ledger WHERE against_type = 'sales_invoice' AND against_id = i.id) o ON true
          WHERE i.customer_id = c.id AND i.status = 'submitted' AND o.open > 0 AND i.due_date < current_date
        ) od ON true
        ORDER BY c.name`);
    case "items":
      return q(sql`SELECT it.*, sup.name AS supplier_name, coalesce(sb.qty, 0)::int AS stock, coalesce(sb.value, 0) AS stock_value,
          (SELECT max(i.date)::text FROM invoice_lines l JOIN sales_invoices i ON i.id = l.invoice_id WHERE l.item_id = it.id AND i.status = 'submitted') AS last_sale,
          (SELECT coalesce(sum(l.qty), 0)::int FROM invoice_lines l JOIN sales_invoices i ON i.id = l.invoice_id
            WHERE l.item_id = it.id AND i.status = 'submitted' AND i.date >= current_date - 30) AS sold_30d
        FROM items it
        LEFT JOIN suppliers sup ON sup.id = it.supplier_id
        LEFT JOIN (SELECT item_id, sum(qty) AS qty, sum(value) AS value FROM stock_balances GROUP BY item_id) sb ON sb.item_id = it.id
        ORDER BY it.name`);
    case "suppliers":
      return q(sql`SELECT s.*, (SELECT coalesce(sum(amount),0) FROM party_ledger WHERE party_type='supplier' AND party_id=s.id) AS balance,
          (SELECT max(g.date)::text FROM grns g WHERE g.supplier_id = s.id AND g.status = 'submitted') AS last_purchase,
          (SELECT count(*)::int FROM purchase_orders p WHERE p.supplier_id = s.id AND p.status = 'submitted' AND NOT p.closed
            AND EXISTS (SELECT 1 FROM po_lines pl WHERE pl.po_id = p.id AND pl.received_qty < pl.qty)) AS open_orders,
          (SELECT coalesce(sum(b.total), 0) FROM purchase_bills b WHERE b.supplier_id = s.id AND b.status = 'submitted'
            AND b.date >= date_trunc('month', current_date)) AS bought_month
        FROM suppliers s ORDER BY s.name`);
    case "warehouses":
      return q(sql`SELECT w.*, coalesce(sb.value, 0) AS stock_value, coalesce(sb.pcs, 0)::int AS stock_pcs, coalesce(sb.items, 0)::int AS item_count
        FROM warehouses w
        LEFT JOIN (SELECT warehouse_id, sum(value) AS value, sum(qty) AS pcs, count(DISTINCT item_id) FILTER (WHERE qty > 0) AS items
          FROM stock_balances GROUP BY warehouse_id) sb ON sb.warehouse_id = w.id
        ORDER BY w.name`);
    case "salespersons":
      return q(sql`SELECT s.*,
          (SELECT array_agg(st.territory_id ORDER BY st.territory_id) FROM salesperson_territories st WHERE st.salesperson_id = s.id) AS territory_ids,
          (SELECT string_agg(t.name, ', ' ORDER BY t.name) FROM salesperson_territories st JOIN territories t ON t.id = st.territory_id
            WHERE st.salesperson_id = s.id) AS areas,
          (SELECT count(*)::int FROM customers c WHERE 'salesperson' = ANY(s.roles) AND ${coversShop(sql`s.id`)}) AS customer_count,
          (SELECT coalesce(sum(i.total), 0) FROM sales_invoices i WHERE i.salesperson_id = s.id AND i.status = 'submitted'
            AND i.date >= date_trunc('month', current_date)) AS sales_month,
          (SELECT coalesce(sum(pl.amount), 0) FROM party_ledger pl JOIN customers c ON c.id = pl.party_id
            WHERE pl.party_type = 'customer' AND 'salesperson' = ANY(s.roles) AND ${coversShop(sql`s.id`)}) AS owed,
          (SELECT coalesce(u.email, u.phone) FROM users u WHERE u.salesperson_id = s.id ORDER BY u.id LIMIT 1) AS login_email
        FROM salespersons s ORDER BY s.name`);
    case "territories":
      return q(sql`SELECT t.*, p.name AS parent, CASE WHEN t.parent_id IS NULL THEN 'city' ELSE 'area' END AS level,
          (SELECT count(*)::int FROM territories x WHERE x.parent_id = t.id) AS sub_count,
          (SELECT string_agg(x.name, ', ' ORDER BY x.name) FROM territories x WHERE x.parent_id = t.id) AS sub_names,
          (SELECT count(*)::int FROM customers c LEFT JOIN territories ct ON ct.id = c.territory_id
            WHERE c.territory_id = t.id OR ct.parent_id = t.id) AS customer_count,
          (SELECT coalesce(sum(pl.amount), 0) FROM party_ledger pl JOIN customers c ON c.id = pl.party_id LEFT JOIN territories ct ON ct.id = c.territory_id
            WHERE pl.party_type = 'customer' AND (c.territory_id = t.id OR ct.parent_id = t.id)) AS owed,
          (SELECT string_agg(DISTINCT s.name, ', ') FROM salesperson_territories st JOIN salespersons s ON s.id = st.salesperson_id
            WHERE st.territory_id IN (t.id, t.parent_id)) AS reps
        FROM territories t LEFT JOIN territories p ON p.id = t.parent_id
        ORDER BY coalesce(p.name, t.name), t.parent_id NULLS FIRST, t.name`);
    default:
      return [];
  }
}

/** The paper copy of one submitted/draft invoice (what the print layout needs), built from `getDoc("sales_invoice", id)`. */
/** The printed Purchase Receipt (goods receipt) sheet. */
export async function grnPrintData(doc: NonNullable<Awaited<ReturnType<typeof getDoc>>>, business: BusinessProfile): Promise<GrnPrintData> {
  const head = doc.head;
  const [x] = await q<{ phone: string | null; address: string | null; po_no: string | null; po_date: string | null; warehouse: string | null }>(sql`
    SELECT s.phone, s.address, p.no AS po_no, p.date::text AS po_date, w.name AS warehouse
    FROM grns g JOIN suppliers s ON s.id = g.supplier_id JOIN warehouses w ON w.id = g.warehouse_id
    LEFT JOIN purchase_orders p ON p.id = g.po_id WHERE g.id = ${head.id}`);
  const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
  return {
    business,
    no: String(head.no),
    date: String(head.date),
    status: String(head.status),
    supplier: { name: String(head.party), phone: str(x?.phone), address: str(x?.address) },
    warehouse: str(x?.warehouse),
    poNo: str(x?.po_no),
    poDate: str(x?.po_date),
    supplierRef: str(head.supplier_ref),
    remarks: str(head.remarks),
    lines: doc.lines.map((l) => ({
      item: String(l.item_name),
      batchNo: str(l.batch_print),
      expiry: str(l.expiry_print),
      ppc: n(l.pcs_per_carton) || 1,
      qty: n(l.qty),
      free: n(l.free_qty),
      rejected: n(l.rejected_qty),
      rate: n(l.rate),
      disc: n(l.disc_pct),
      amount: n(l.amount),
      custom: (l.custom ?? {}) as CustomValues,
      charges: (l.charges ?? []) as ChargeSnap[],
    })),
    ...(await printSetup("grn", head)),
    subtotal: doc.lines.reduce((t, l) => t + n(l.amount), 0),
    total: n(head.total),
  };
}

export async function invoicePrintData(doc: NonNullable<Awaited<ReturnType<typeof getDoc>>>, business: BusinessProfile): Promise<InvoicePrintData> {
  const { head, lines } = doc;
  const id = Number(head.id);
  const [x] = await q(sql`SELECT c.name, c.owner_name, c.phone, c.address, c.license_no, c.cnic,
      coalesce(pt.name, t.name) AS region, so.no AS so_no, so.date::text AS so_date,
      (SELECT u.name FROM deliveries d JOIN users u ON u.id = d.assigned_to
        WHERE (d.invoice_id = i.id OR (i.so_id IS NOT NULL AND d.so_id = i.so_id)) AND d.status <> 'cancelled' ORDER BY d.id DESC LIMIT 1) AS delivery_man,
      (SELECT a.actor FROM activity_log a WHERE a.entity_kind = 'sales_invoice' AND a.entity_id = i.id ORDER BY a.id LIMIT 1) AS made_by,
      -- What the shop owed just before this invoice was posted (draft: owes now).
      (SELECT coalesce(sum(pl.amount), 0) FROM party_ledger pl WHERE pl.party_type = 'customer' AND pl.party_id = i.customer_id
        AND pl.id < coalesce((SELECT min(x.id) FROM party_ledger x WHERE x.voucher_type = 'sales_invoice' AND x.voucher_id = i.id), 9223372036854775807)) AS prev_balance
    FROM sales_invoices i JOIN customers c ON c.id = i.customer_id
    LEFT JOIN territories t ON t.id = c.territory_id LEFT JOIN territories pt ON pt.id = t.parent_id
    LEFT JOIN sales_orders so ON so.id = i.so_id
    WHERE i.id = ${id}`);
  // Batch no. and expiry per line: the batches it left from (submitted), else the batch picked on it (draft).
  const bt = await q<{ line_id: number; batch_no: string | null; expiry: string | null }>(sql`
    SELECT l.id AS line_id,
      coalesce((SELECT string_agg(b.batch_no, ', ' ORDER BY a.id) FROM invoice_line_allocations a JOIN batches b ON b.id = a.batch_id WHERE a.invoice_line_id = l.id), pb.batch_no) AS batch_no,
      coalesce((SELECT string_agg(to_char(b.expiry_date, 'MM/YYYY'), ', ' ORDER BY a.id) FROM invoice_line_allocations a JOIN batches b ON b.id = a.batch_id
        WHERE a.invoice_line_id = l.id AND b.expiry_date IS NOT NULL), to_char(pb.expiry_date, 'MM/YYYY')) AS expiry
    FROM invoice_lines l LEFT JOIN batches pb ON pb.id = l.batch_id WHERE l.invoice_id = ${id}`);
  const s = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
  return {
    business,
    no: String(head.no),
    date: String(head.date),
    dueDate: s(head.due_date),
    status: String(head.status),
    paymentLabel: String(head.badge?.label ?? ""),
    customer: {
      name: s(x?.name) ?? String(head.party),
      owner: s(x?.owner_name),
      phone: s(x?.phone),
      address: s(x?.address),
      licenseNo: s(x?.license_no),
      cnic: s(x?.cnic),
      region: s(x?.region),
    },
    salesperson: s(head.extra),
    deliveryMan: s(x?.delivery_man),
    madeBy: s(x?.made_by),
    orderNo: s(x?.so_no),
    orderDate: s(x?.so_date),
    lines: lines.map((l) => {
      const b = bt.find((r) => Number(r.line_id) === Number(l.id));
      return {
        item: String(l.item_name),
        batchNo: b?.batch_no ?? null,
        expiry: b?.expiry ?? null,
        ppc: n(l.pcs_per_carton) || 1,
        qty: n(l.qty),
        tp: n(l.tp),
        bonus: n(l.bonus_qty),
        discPct: n(l.disc_pct),
        taxPct: n(l.tax_pct),
        awhPct: n(l.awh_pct),
        amount: n(l.amount),
        custom: (l.custom ?? {}) as CustomValues,
        charges: (l.charges ?? []) as ChargeSnap[],
      };
    }),
    ...(await printSetup("sales_invoice", head)),
    subtotal: lines.reduce((t, l) => t + n(l.amount), 0),
    total: n(head.total),
    paid: Math.max(0, n(head.total) - n(head.open)),
    due: n(head.open),
    prevBalance: n(x?.prev_balance),
    remarks: s(head.remarks),
  };
}

/**
 * Open sales-order lines that the stock can't cover. Stock in the order's warehouse, plus what open purchase
 * orders (draft or confirmed) still bring there, goes to the oldest orders first; `short` is the pieces still
 * missing on each line (free pieces included). Once a purchase order covers a line, it drops off.
 */
export async function shortOrderLines() {
  const rows = await q(sql`
    WITH pend AS (
      SELECT so.id AS so_id, so.no, so.date::text AS date, so.warehouse_id, c.id AS customer_id, c.name AS customer,
             so.salesperson_id, sp.name AS rep, l.id AS line_id, l.item_id, it.name AS item, it.code, it.pcs_per_carton,
             (l.qty - l.invoiced_qty) + CASE WHEN l.invoiced_qty = 0 THEN l.bonus_qty ELSE 0 END AS need
      FROM so_lines l
      JOIN sales_orders so ON so.id = l.so_id
      JOIN customers c ON c.id = so.customer_id
      JOIN items it ON it.id = l.item_id
      LEFT JOIN salespersons sp ON sp.id = so.salesperson_id
      WHERE so.status = 'submitted' AND NOT so.closed AND l.qty > l.invoiced_qty
    ),
    stk AS (SELECT item_id, warehouse_id, sum(qty) AS qty FROM stock_balances GROUP BY 1, 2),
    onpo AS (
      SELECT pl.item_id, po.warehouse_id, sum(pl.qty - pl.received_qty) AS qty
      FROM po_lines pl JOIN purchase_orders po ON po.id = pl.po_id
      WHERE po.status IN ('draft', 'submitted') AND NOT po.closed AND pl.qty > pl.received_qty
      GROUP BY 1, 2
    ),
    run AS (
      SELECT p.*, greatest(coalesce(s.qty, 0), 0) AS stock, coalesce(o.qty, 0) AS on_po,
             sum(p.need) OVER (PARTITION BY p.item_id, p.warehouse_id ORDER BY p.date, p.so_id, p.line_id) AS cum
      FROM pend p
      LEFT JOIN stk s ON s.item_id = p.item_id AND s.warehouse_id = p.warehouse_id
      LEFT JOIN onpo o ON o.item_id = p.item_id AND o.warehouse_id = p.warehouse_id
    )
    SELECT *, least(need, cum - stock - on_po) AS short FROM run WHERE cum > stock + on_po
    ORDER BY date DESC, so_id DESC, line_id`);
  return rows.map((r) => ({
    soId: n(r.so_id),
    no: String(r.no),
    date: String(r.date),
    customerId: n(r.customer_id),
    customer: String(r.customer),
    repId: r.salesperson_id === null ? null : n(r.salesperson_id),
    rep: r.rep === null ? null : String(r.rep),
    lineId: n(r.line_id),
    itemId: n(r.item_id),
    item: String(r.item),
    code: String(r.code ?? ""),
    pcsPerCarton: n(r.pcs_per_carton),
    need: n(r.need),
    stock: n(r.stock),
    onPo: n(r.on_po),
    short: n(r.short),
  }));
}
export type ShortLine = Awaited<ReturnType<typeof shortOrderLines>>[number];
