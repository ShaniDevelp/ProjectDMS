import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import type { SessionUser } from "./auth/session";
import { logDoc } from "./activity";
import { deleteDraft } from "./drafts";
import { badgeFor } from "./queries";
import { createSalesOrder, submitSalesOrder } from "./selling";
import { DomainError, today, toNum } from "./util";

/**
 * Everything a salesperson may see or do. Every query here is pinned to ONE salesperson id (taken from
 * the signed-in user, never from the request), so a rep can only ever read their own orders, shops and
 * numbers. The distributor (tenant) boundary underneath is enforced by the database itself.
 */

type Row = Record<string, unknown>;

async function q<T = Row>(query: SQL): Promise<T[]> {
  await connection(); // always read fresh at request time
  return (await db.execute(query)).rows as T[];
}

/** Same, for server actions (connection() is for rendering only). */
async function qa<T = Row>(query: SQL): Promise<T[]> {
  return (await db.execute(query)).rows as T[];
}

const n = (v: unknown) => toNum(v as string);

/** The salesperson profile this login is tied to. Throws a readable error when the admin has not linked one. */
export function repId(user: Pick<SessionUser, "role" | "salespersonId">): number {
  if (user.role !== "salesperson") throw new DomainError("This is only for salespeople");
  if (!user.salespersonId) throw new DomainError("Your login is not linked to a salesperson profile yet. Ask your administrator.");
  return user.salespersonId;
}

const openInv = sql`(SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE against_type = 'sales_invoice' AND against_id = i.id)`;

// ───────────────────────── dashboard ─────────────────────────

export async function repDashboard(sp: number) {
  const d = today();
  const monthStart = sql`date_trunc('month', ${d}::date)`;
  const [daily, [k], aging, recent, topShops, topItems] = await Promise.all([
    // Orders booked and bills raised per day, last 30 days (empty days still appear).
    q(sql`SELECT g.day::date::text AS day,
        coalesce((SELECT sum(total) FROM sales_orders WHERE status = 'submitted' AND salesperson_id = ${sp} AND date = g.day::date), 0) AS booked,
        coalesce((SELECT sum(total) FROM sales_invoices WHERE status = 'submitted' AND salesperson_id = ${sp} AND date = g.day::date), 0) AS billed
      FROM generate_series(${d}::date - 29, ${d}::date, interval '1 day') g(day) ORDER BY 1`),
    q(sql`SELECT
        (SELECT coalesce(sum(total), 0) FROM sales_orders WHERE status = 'submitted' AND salesperson_id = ${sp} AND date = ${d}) AS booked_today,
        (SELECT count(*)::int FROM sales_orders WHERE status = 'submitted' AND salesperson_id = ${sp} AND date = ${d}) AS orders_today,
        (SELECT coalesce(sum(total), 0) FROM sales_orders WHERE status = 'submitted' AND salesperson_id = ${sp} AND date >= ${monthStart} AND date <= ${d}) AS booked_month,
        (SELECT count(*)::int FROM sales_orders WHERE status = 'submitted' AND salesperson_id = ${sp} AND date >= ${monthStart} AND date <= ${d}) AS orders_month,
        (SELECT coalesce(sum(total), 0) FROM sales_orders WHERE status = 'submitted' AND salesperson_id = ${sp}
          AND date >= (${monthStart} - interval '1 month')::date
          AND date <= (${monthStart} - interval '1 month')::date + (${d}::date - ${monthStart}::date)) AS booked_last_mtd,
        (SELECT coalesce(sum(total), 0) FROM sales_invoices WHERE status = 'submitted' AND salesperson_id = ${sp} AND date >= ${monthStart} AND date <= ${d}) AS billed_month,
        (SELECT coalesce(sum(total), 0) FROM sales_invoices WHERE status = 'submitted' AND salesperson_id = ${sp}
          AND date >= (${monthStart} - interval '1 month')::date
          AND date <= (${monthStart} - interval '1 month')::date + (${d}::date - ${monthStart}::date)) AS billed_last_mtd,
        (SELECT coalesce(sum(amount), 0) FROM receipts WHERE status = 'submitted' AND salesperson_id = ${sp} AND date >= ${monthStart} AND date <= ${d}) AS collected_month,
        (SELECT count(*)::int FROM sales_orders so WHERE so.status = 'submitted' AND NOT so.closed AND so.salesperson_id = ${sp}
          AND EXISTS (SELECT 1 FROM so_lines l WHERE l.so_id = so.id AND l.invoiced_qty < l.qty)) AS to_deliver,
        (SELECT coalesce(sum(greatest(l.qty - l.invoiced_qty, 0) * l.rate), 0) FROM so_lines l JOIN sales_orders so ON so.id = l.so_id
          WHERE so.status = 'submitted' AND NOT so.closed AND so.salesperson_id = ${sp}) AS to_deliver_amt,
        (SELECT count(*)::int FROM customers WHERE salesperson_id = ${sp} AND NOT blocked) AS shops,
        (SELECT count(DISTINCT customer_id)::int FROM sales_orders WHERE status = 'submitted' AND salesperson_id = ${sp} AND date >= ${monthStart} AND date <= ${d}) AS shops_ordered,
        (SELECT coalesce(sum(pl.amount), 0) FROM party_ledger pl JOIN customers c ON c.id = pl.party_id
          WHERE pl.party_type = 'customer' AND c.salesperson_id = ${sp}) AS owed`),
    // His shops' bills that are past due: what to chase.
    q(sql`SELECT i.id, i.no, c.id AS customer_id, c.name AS customer, (${d}::date - i.due_date) AS days, ${openInv} AS open
      FROM sales_invoices i JOIN customers c ON c.id = i.customer_id
      WHERE i.status = 'submitted' AND c.salesperson_id = ${sp} AND i.due_date < ${d} AND ${openInv} > 0
      ORDER BY i.due_date LIMIT 6`),
    q(sql`SELECT d.id, d.no, d.date::text, d.status, d.closed, d.total, c.name AS party,
        (SELECT sum(qty) FROM so_lines WHERE so_id = d.id) AS total_qty, (SELECT sum(least(invoiced_qty, qty)) FROM so_lines WHERE so_id = d.id) AS done_qty
      FROM sales_orders d JOIN customers c ON c.id = d.customer_id
      WHERE d.salesperson_id = ${sp} AND d.status <> 'draft' ORDER BY d.id DESC LIMIT 6`),
    q(sql`SELECT c.id, c.name, sum(o.total) AS total, count(*)::int AS orders FROM sales_orders o JOIN customers c ON c.id = o.customer_id
      WHERE o.status = 'submitted' AND o.salesperson_id = ${sp} AND o.date >= ${monthStart} GROUP BY c.id, c.name ORDER BY 3 DESC LIMIT 5`),
    q(sql`SELECT it.id, it.name, sum(l.amount) AS total, sum(l.qty)::int AS qty, it.pcs_per_carton FROM so_lines l
      JOIN sales_orders o ON o.id = l.so_id JOIN items it ON it.id = l.item_id
      WHERE o.status = 'submitted' AND o.salesperson_id = ${sp} AND o.date >= ${monthStart} GROUP BY it.id ORDER BY 3 DESC LIMIT 5`),
  ]);
  const overdue = aging.map((r) => ({ id: Number(r.id), no: String(r.no), customerId: Number(r.customer_id), customer: String(r.customer), days: Number(r.days), open: n(r.open) }));
  return {
    today: d,
    daily: daily.map((r) => ({ day: String(r.day), booked: n(r.booked), billed: n(r.billed) })),
    bookedToday: n(k.booked_today),
    ordersToday: Number(k.orders_today),
    bookedMonth: n(k.booked_month),
    ordersMonth: Number(k.orders_month),
    bookedLastMtd: n(k.booked_last_mtd),
    billedMonth: n(k.billed_month),
    billedLastMtd: n(k.billed_last_mtd),
    collectedMonth: n(k.collected_month),
    toDeliver: Number(k.to_deliver),
    toDeliverAmt: n(k.to_deliver_amt),
    shops: Number(k.shops),
    shopsOrdered: Number(k.shops_ordered),
    owed: n(k.owed),
    overdue,
    recent: recent.map((r) => ({ id: Number(r.id), no: String(r.no), date: String(r.date), party: String(r.party), total: n(r.total), badge: badgeFor("sales_order", r) })),
    topShops: topShops.map((r) => ({ id: Number(r.id), name: String(r.name), total: n(r.total), orders: Number(r.orders) })),
    topItems: topItems.map((r) => ({ id: Number(r.id), name: String(r.name), total: n(r.total), qty: Number(r.qty), ppc: Number(r.pcs_per_carton) })),
  };
}

// ───────────────────────── orders ─────────────────────────

export const ORDER_FILTERS = {
  all: "All",
  pending: "To deliver",
  delivered: "Delivered",
  cancelled: "Cancelled",
} as const;
export type OrderFilter = keyof typeof ORDER_FILTERS;

export async function repOrders(sp: number) {
  const rows = await q(sql`SELECT d.id, d.no, d.date::text, d.status, d.closed, d.total, c.name AS party, c.id AS customer_id,
      (SELECT sum(qty) FROM so_lines WHERE so_id = d.id) AS total_qty, (SELECT sum(least(invoiced_qty, qty)) FROM so_lines WHERE so_id = d.id) AS done_qty
    FROM sales_orders d JOIN customers c ON c.id = d.customer_id
    WHERE d.salesperson_id = ${sp} AND d.status <> 'draft' ORDER BY d.id DESC LIMIT 300`);
  return rows.map((r) => {
    const badge = badgeFor("sales_order", r);
    const done = n(r.total_qty) > 0 && n(r.done_qty) >= n(r.total_qty);
    const filter: Exclude<OrderFilter, "all"> = r.status === "cancelled" ? "cancelled" : done ? "delivered" : "pending";
    return { id: Number(r.id), no: String(r.no), date: String(r.date), party: String(r.party), customerId: Number(r.customer_id), total: n(r.total), badge, filter };
  });
}

/** One of this salesperson's orders, or null (also null for anyone else's order). */
export async function repOrder(sp: number, id: number) {
  const [head] = await q(sql`SELECT d.id, d.no, d.date::text, d.status, d.closed, d.total, d.remarks, d.submitted_at, c.id AS customer_id, c.name AS party, c.phone,
      (SELECT sum(qty) FROM so_lines WHERE so_id = d.id) AS total_qty, (SELECT sum(least(invoiced_qty, qty)) FROM so_lines WHERE so_id = d.id) AS done_qty
    FROM sales_orders d JOIN customers c ON c.id = d.customer_id
    WHERE d.id = ${id} AND d.salesperson_id = ${sp} AND d.status <> 'draft'`);
  if (!head) return null;
  const [lines, bills] = await Promise.all([
    q(sql`SELECT l.id, l.qty, l.rate, l.amount, l.invoiced_qty, it.name AS item, it.code, it.pcs_per_carton FROM so_lines l JOIN items it ON it.id = l.item_id WHERE l.so_id = ${id} ORDER BY l.id`),
    q(sql`SELECT i.id, i.no, i.date::text, i.total, ${openInv} AS open FROM sales_invoices i WHERE i.so_id = ${id} AND i.status = 'submitted' ORDER BY i.id`),
  ]);
  return {
    id: Number(head.id),
    no: String(head.no),
    date: String(head.date),
    status: String(head.status),
    total: n(head.total),
    remarks: (head.remarks as string | null) ?? null,
    customerId: Number(head.customer_id),
    customer: String(head.party),
    phone: (head.phone as string | null) ?? null,
    badge: badgeFor("sales_order", head),
    lines: lines.map((l) => ({
      id: Number(l.id),
      item: String(l.item),
      code: String(l.code),
      ppc: Number(l.pcs_per_carton),
      qty: Number(l.qty),
      invoiced: Number(l.invoiced_qty),
      rate: n(l.rate),
      amount: n(l.amount),
    })),
    bills: bills.map((b) => ({ id: Number(b.id), no: String(b.no), date: String(b.date), total: n(b.total), open: n(b.open) })),
  };
}

// ───────────────────────── shops ─────────────────────────

export async function repShops(sp: number) {
  const d = today();
  const rows = await q(sql`SELECT c.id, c.name, c.phone, c.address, c.credit_limit, c.credit_days, c.blocked, t.name AS territory,
      (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE party_type = 'customer' AND party_id = c.id) AS balance,
      (SELECT coalesce(sum(${openInv}), 0) FROM sales_invoices i WHERE i.customer_id = c.id AND i.status = 'submitted' AND i.due_date < ${d} AND ${openInv} > 0) AS overdue,
      (SELECT max(date)::text FROM sales_orders WHERE customer_id = c.id AND salesperson_id = ${sp} AND status = 'submitted') AS last_order,
      (SELECT coalesce(sum(total), 0) FROM sales_orders WHERE customer_id = c.id AND salesperson_id = ${sp} AND status = 'submitted'
        AND date >= date_trunc('month', ${d}::date)) AS month_booked
    FROM customers c LEFT JOIN territories t ON t.id = c.territory_id
    WHERE c.salesperson_id = ${sp} ORDER BY c.name`);
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    phone: (r.phone as string | null) ?? null,
    address: (r.address as string | null) ?? null,
    territory: (r.territory as string | null) ?? null,
    creditLimit: r.credit_limit === null ? null : n(r.credit_limit),
    creditDays: Number(r.credit_days),
    blocked: Boolean(r.blocked),
    balance: n(r.balance),
    overdue: n(r.overdue),
    lastOrder: (r.last_order as string | null) ?? null,
    monthBooked: n(r.month_booked),
  }));
}

// ───────────────────────── new order ─────────────────────────

/** Pick-lists for the order form: only this rep's shops, and no cost prices, suppliers or stock. */
export async function repFormOptions(sp: number, me: { name: string }) {
  const [items, customers] = await Promise.all([
    q<{ id: number; code: string; name: string; pcs_per_carton: number; sell_rate: string }>(
      sql`SELECT id, code, name, pcs_per_carton, sell_rate FROM items WHERE active ORDER BY name`,
    ),
    q<{ id: number; name: string; credit_limit: string | null; credit_days: number; balance: string }>(
      sql`SELECT c.id, c.name, c.credit_limit, c.credit_days,
            (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE party_type = 'customer' AND party_id = c.id) AS balance
          FROM customers c WHERE NOT c.blocked AND c.salesperson_id = ${sp} ORDER BY c.name`,
    ),
  ]);
  return {
    items: items.map((i) => ({ id: i.id, code: i.code, name: i.name, pcs_per_carton: i.pcs_per_carton, has_batch: false, buy_rate: 0, sell_rate: n(i.sell_rate) })),
    customers: customers.map((c) => ({
      id: c.id,
      name: c.name,
      salesperson_id: sp,
      credit_limit: c.credit_limit === null ? null : n(c.credit_limit),
      credit_days: Number(c.credit_days),
      balance: n(c.balance),
    })),
    suppliers: [] as { id: number; name: string }[],
    warehouses: [] as { id: number; name: string; kind: string }[],
    salespersons: [{ id: sp, name: me.name }],
    territories: [] as { id: number; name: string }[],
    stock: [] as { item_id: number; warehouse_id: number; qty: number }[],
    batches: [] as { id: number; item_id: number; warehouse_id: number; batch_no: string; expiry_date: string | null; qty: number; days_left: number | null }[],
    customerTypes: [] as string[],
  };
}

const repOrderInput = z.object({
  customerId: z.coerce.number().int().positive("Choose a shop"),
  remarks: z.string().trim().max(500).optional().nullable(),
  lines: z
    .array(
      z.object({
        itemId: z.coerce.number().int().positive(),
        qty: z.coerce.number().int("Qty must be whole pieces").positive("Qty must be more than 0"),
      }),
    )
    .min(1, "Add at least one item")
    .max(100),
});

/**
 * A salesperson books an order for one of their own shops. The shop, salesperson, price and warehouse are
 * decided here, not by the browser. The order is confirmed straight away (credit is checked) and the
 * admin sees it in their notifications. If confirming fails, nothing is left behind.
 */
export async function createRepOrder(user: SessionUser, input: unknown): Promise<{ id: number; no: string }> {
  const sp = repId(user);
  const v = repOrderInput.parse(input);

  const [shop] = await qa<{ id: number }>(sql`SELECT id FROM customers WHERE id = ${v.customerId} AND salesperson_id = ${sp}`);
  if (!shop) throw new DomainError("That shop is not on your list");

  // Items must be active; the selling price comes from the item, so a rep cannot change it.
  const ids = [...new Set(v.lines.map((l) => l.itemId))];
  const items = await qa<{ id: number; sell_rate: string }>(sql`SELECT id, sell_rate FROM items WHERE active AND id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
  const rateOf = new Map(items.map((i) => [i.id, n(i.sell_rate)]));
  if (ids.some((i) => !rateOf.has(i))) throw new DomainError("One of the items is no longer available");

  // The order is booked against the main godown; the admin decides which stock actually delivers it.
  const [wh] = await qa<{ id: number }>(sql`SELECT id FROM warehouses WHERE active ORDER BY (kind = 'godown') DESC, id LIMIT 1`);
  if (!wh) throw new DomainError("No warehouse is set up yet. Ask your administrator.");

  const so = await createSalesOrder({
    customerId: v.customerId,
    salespersonId: sp,
    warehouseId: wh.id,
    remarks: v.remarks || null,
    lines: v.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: rateOf.get(l.itemId)! })),
  });
  try {
    await submitSalesOrder(so.id);
  } catch (e) {
    await deleteDraft("sales_order", so.id).catch(() => undefined);
    throw e;
  }
  await logDoc("submitted", "sales_order", so.id, undefined, `New order booked by ${user.name} (salesperson)`);
  return { id: so.id, no: so.no };
}
