import "server-only";
import { sql } from "drizzle-orm";
import type { db } from "@/db";
import { cancelReceiptTx, cancelSalesInvoiceTx, cancelSalesOrderTx, cancelSalesReturnTx } from "./selling";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type PersonRecords = { orders: number[]; invoices: number[]; returns: number[]; receipts: number[]; deliveries: number[]; shops: number };

/** Postgres int[] literal for a parameter: ids are integers, so this is safe, and an empty list stays valid. */
const arr = (ids: number[]) => `{${ids.map((n) => Math.trunc(n)).join(",")}}`;
const idsOf = (r: { rows: Record<string, unknown>[] }) => r.rows.map((x) => Number(x.id));

/**
 * Everything that goes when a person is deleted: their orders, the bills made from those orders or under their
 * name, the returns of those bills, their receipts and every receipt paying those bills, and their deliveries.
 * Runs as the tenant (inside its transaction).
 */
export async function personRecords(tx: Tx, employeeId: number | null, userId: number | null): Promise<PersonRecords> {
  const emp = employeeId ?? -1;
  const uid = userId ?? -1;
  const orders = idsOf(await tx.execute(sql`SELECT id FROM sales_orders WHERE salesperson_id = ${emp}`));
  const invoices = idsOf(await tx.execute(sql`SELECT id FROM sales_invoices WHERE salesperson_id = ${emp} OR so_id = ANY(${arr(orders)}::int[])`));
  const returns = idsOf(await tx.execute(sql`SELECT id FROM sales_returns WHERE invoice_id = ANY(${arr(invoices)}::int[])`));
  const receipts = idsOf(
    await tx.execute(sql`SELECT id FROM receipts WHERE salesperson_id = ${emp}
      OR id IN (SELECT receipt_id FROM receipt_allocations WHERE invoice_id = ANY(${arr(invoices)}::int[]))
      OR id IN (SELECT paid_receipt_id FROM sales_invoices WHERE id = ANY(${arr(invoices)}::int[]) AND paid_receipt_id IS NOT NULL)`),
  );
  const deliveries = idsOf(
    await tx.execute(sql`SELECT id FROM deliveries WHERE assigned_to = ${uid} OR so_id = ANY(${arr(orders)}::int[]) OR invoice_id = ANY(${arr(invoices)}::int[])`),
  );
  const [{ n }] = (await tx.execute(sql`SELECT count(*)::int AS n FROM customers WHERE salesperson_id = ${emp}`)).rows as { n: number }[];
  return { orders, invoices, returns, receipts, deliveries, shops: Number(n) };
}

const submitted = async (tx: Tx, table: string, ids: number[]) =>
  ids.length ? idsOf(await tx.execute(sql`SELECT id FROM ${sql.identifier(table)} WHERE id = ANY(${arr(ids)}::int[]) AND status = 'submitted' ORDER BY id DESC`)) : [];

/**
 * Delete a person's records for good. Submitted documents are cancelled first through the normal cancel path, so
 * stock and shop balances move back exactly as a cancel would; then the documents and their (now net-zero) ledger
 * rows are removed. Shops they looked after stay, without a salesperson. The login itself is removed by the caller.
 */
export async function wipePerson(tx: Tx, employeeId: number | null, userId: number | null) {
  const r = await personRecords(tx, employeeId, userId);
  for (const id of await submitted(tx, "sales_returns", r.returns)) await cancelSalesReturnTx(tx, id);
  for (const id of await submitted(tx, "receipts", r.receipts)) await cancelReceiptTx(tx, id);
  for (const id of await submitted(tx, "sales_invoices", r.invoices)) await cancelSalesInvoiceTx(tx, id);
  for (const id of await submitted(tx, "sales_orders", r.orders)) await cancelSalesOrderTx(tx, id);

  const inv = arr(r.invoices);
  const ret = arr(r.returns);
  const rc = arr(r.receipts);
  const ord = arr(r.orders);
  const del = arr(r.deliveries);
  await tx.execute(sql`DELETE FROM party_ledger WHERE (voucher_type = 'sales_invoice' AND voucher_id = ANY(${inv}::int[]))
    OR (voucher_type = 'sales_return' AND voucher_id = ANY(${ret}::int[])) OR (voucher_type = 'receipt' AND voucher_id = ANY(${rc}::int[]))`);
  await tx.execute(sql`DELETE FROM stock_ledger WHERE (voucher_type = 'sales_invoice' AND voucher_id = ANY(${inv}::int[]))
    OR (voucher_type = 'sales_return' AND voucher_id = ANY(${ret}::int[]))`);
  await tx.execute(sql`DELETE FROM attachments WHERE (doc_kind = 'sales_order' AND doc_id = ANY(${ord}::int[]))
    OR (doc_kind = 'sales_invoice' AND doc_id = ANY(${inv}::int[])) OR (doc_kind = 'sales_return' AND doc_id = ANY(${ret}::int[]))
    OR (doc_kind = 'receipt' AND doc_id = ANY(${rc}::int[]))`);
  if (userId) await tx.execute(sql`UPDATE deliveries SET assigned_by = NULL WHERE assigned_by = ${userId} AND NOT (id = ANY(${del}::int[]))`);
  await tx.execute(sql`DELETE FROM deliveries WHERE id = ANY(${del}::int[])`);
  await tx.execute(sql`UPDATE sales_invoices SET paid_receipt_id = NULL WHERE paid_receipt_id = ANY(${rc}::int[])`);
  await tx.execute(sql`DELETE FROM receipts WHERE id = ANY(${rc}::int[])`);
  await tx.execute(sql`DELETE FROM sales_returns WHERE id = ANY(${ret}::int[])`);
  await tx.execute(sql`DELETE FROM sales_invoices WHERE id = ANY(${inv}::int[])`);
  await tx.execute(sql`DELETE FROM sales_orders WHERE id = ANY(${ord}::int[])`);
  if (employeeId) {
    await tx.execute(sql`UPDATE customers SET salesperson_id = NULL WHERE salesperson_id = ${employeeId}`);
    await tx.execute(sql`DELETE FROM salespersons WHERE id = ${employeeId}`);
  }
  return r;
}
