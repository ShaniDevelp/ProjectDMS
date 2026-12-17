import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { calcLine, type ChargeSnap } from "@/lib/doc-fields";
import { round2 } from "./util";

type Row = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0) || 0;

export type TaxLine = { key: string; label: string; role: string; side: "sales" | "purchases"; docs: number; amount: number };
export type CommissionLine = { salesperson: string; invoices: number; sales: number; commission: number };

const range = (col: SQL, from: string, to: string) =>
  sql`${from ? sql`AND ${col} >= ${from}::date` : sql``} ${to ? sql`AND ${col} <= ${to}::date` : sql``}`;

/**
 * Taxes, discounts and charges on submitted sales invoices and purchase bills in a period: the built-in sale tax / AWH,
 * plus every custom money column (from what each document saved, so changing a column later does not change this),
 * and commission per salesperson.
 */
export async function taxReport(from: string, to: string) {
  const [lines, heads, bills, billHeads] = await Promise.all([
    db.execute(sql`SELECT i.id AS doc_id, coalesce(sp.name, '—') AS salesperson, l.qty, l.tp, l.disc_pct, l.tax_pct, l.awh_pct, l.bonus_qty, l.amount, l.charges
      FROM invoice_lines l JOIN sales_invoices i ON i.id = l.invoice_id LEFT JOIN salespersons sp ON sp.id = i.salesperson_id
      WHERE i.status = 'submitted' ${range(sql`i.date`, from, to)}`),
    db.execute(sql`SELECT i.id AS doc_id, i.charges FROM sales_invoices i WHERE i.status = 'submitted' AND i.charges <> '[]'::jsonb ${range(sql`i.date`, from, to)}`),
    db.execute(sql`SELECT b.id AS doc_id, l.charges FROM bill_lines l JOIN purchase_bills b ON b.id = l.bill_id
      WHERE b.status = 'submitted' AND l.charges <> '[]'::jsonb ${range(sql`b.date`, from, to)}`),
    db.execute(sql`SELECT b.id AS doc_id, b.charges FROM purchase_bills b WHERE b.status = 'submitted' AND b.charges <> '[]'::jsonb ${range(sql`b.date`, from, to)}`),
  ]);

  const acc = new Map<string, TaxLine & { ids: Set<number> }>();
  const add = (side: TaxLine["side"], key: string, label: string, role: string, docId: number, amount: number) => {
    if (!amount) return;
    const k = `${side}:${key}`;
    const a = acc.get(k) ?? { key: k, label, role, side, docs: 0, amount: 0, ids: new Set<number>() };
    a.amount = round2(a.amount + amount);
    a.ids.add(docId);
    acc.set(k, a);
  };
  const reps = new Map<string, CommissionLine & { ids: Set<number> }>();

  for (const r of lines.rows as Row[]) {
    const charges = (r.charges ?? []) as ChargeSnap[];
    const id = n(r.doc_id);
    // Built-in sale tax / AWH, on the line as it was saved (custom discounts before them included).
    const c = calcLine({ qty: n(r.qty), rate: n(r.tp), discPct: n(r.disc_pct), taxPct: n(r.tax_pct), awhPct: n(r.awh_pct), bonus: n(r.bonus_qty), sales: true }, [], {}, {});
    const customDisc = charges.filter((x) => x.role === "discount").reduce((t, x) => t + x.amount, 0);
    const value = round2(c.value - customDisc);
    const tax = round2((value * n(r.tax_pct)) / 100);
    const customTax = charges.filter((x) => x.role === "tax").reduce((t, x) => t + x.amount, 0);
    const awh = round2(((value + tax + customTax) * n(r.awh_pct)) / 100);
    add("sales", "builtin:tax", "Sale Tax", "tax", id, tax);
    add("sales", "builtin:awh", "AWH Tax", "tax", id, awh);
    for (const x of charges) add("sales", `f:${x.id}`, x.label, x.role, id, x.amount);
    const sp = String(r.salesperson);
    const rep = reps.get(sp) ?? { salesperson: sp, invoices: 0, sales: 0, commission: 0, ids: new Set<number>() };
    rep.ids.add(id);
    rep.sales = round2(rep.sales + n(r.amount));
    rep.commission = round2(rep.commission + charges.filter((x) => x.role === "commission").reduce((t, x) => t + x.amount, 0));
    reps.set(sp, rep);
  }
  for (const r of heads.rows as Row[]) for (const x of (r.charges ?? []) as ChargeSnap[]) add("sales", `f:${x.id}`, x.label, x.role, n(r.doc_id), x.amount);
  for (const r of [...(bills.rows as Row[]), ...(billHeads.rows as Row[])]) for (const x of (r.charges ?? []) as ChargeSnap[]) add("purchases", `f:${x.id}`, x.label, x.role, n(r.doc_id), x.amount);

  const items = [...acc.values()].map(({ ids, ...a }) => ({ ...a, docs: ids.size })).sort((a, b) => a.side.localeCompare(b.side) || a.role.localeCompare(b.role) || b.amount - a.amount);
  const commission = [...reps.values()]
    .filter((r) => r.commission)
    .map(({ ids, ...r }) => ({ ...r, invoices: ids.size }))
    .sort((a, b) => b.commission - a.commission);
  return { items, commission };
}
