import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";

/**
 * The "Collected by" person for money a delivery man takes: a salesperson record with his name (made on first use,
 * so receipts can show who collected). Returns its id.
 */
export async function collectorSalespersonId(name: string): Promise<number> {
  await db.execute(sql`INSERT INTO salespersons (name) VALUES (${name}) ON CONFLICT DO NOTHING`);
  const res = await db.execute(sql`SELECT id FROM salespersons WHERE name = ${name} LIMIT 1`);
  return Number((res.rows[0] as { id: number }).id);
}

/**
 * SQL: money a delivery man took at the shop for an invoice that the office has not yet received (booked as a receipt).
 * It never changes the invoice's paid status by itself: that only moves when the admin records the receipt.
 */
export const toReceiveSql = (invoiceId: SQL) => sql`greatest(0,
  coalesce((SELECT sum(x.collected) FROM deliveries x WHERE x.invoice_id = ${invoiceId} AND x.status IN ('delivered', 'partial')), 0)
  - coalesce((SELECT sum(a.amount) FROM receipt_allocations a JOIN receipts r ON r.id = a.receipt_id
      WHERE a.invoice_id = ${invoiceId} AND r.status = 'submitted'
        AND r.created_at >= (SELECT min(x.completed_at) FROM deliveries x WHERE x.invoice_id = ${invoiceId} AND x.status IN ('delivered', 'partial'))), 0))`;
