import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { authDb, db } from "@/db";
import { users } from "@/db/schema";
import { normRoles, type Role } from "@/lib/roles";
import { cashCheck } from "./cash-check";
import { coversShop } from "./coverage";
import { addDays, today, toNum } from "./util";

/**
 * Read-only numbers for the business owner (/owner). Nothing here writes. Every query runs under the request's tenant
 * (row-level security), and the login list is filtered by the owner's own distributor.
 */

type Row = Record<string, unknown>;
const n = (v: unknown) => toNum(v as string);
const i = (v: unknown) => Number(v ?? 0) || 0;
const s = (v: unknown) => (v == null ? null : String(v));
async function q(query: SQL): Promise<Row[]> {
  return (await db.execute(query)).rows as Row[];
}

// ───────────────────────── periods ─────────────────────────

export type OwnerPeriodKey = "month" | "last_month" | "90d" | "year" | "custom";
export type OwnerPeriod = { key: OwnerPeriodKey; from: string; to: string; prevFrom: string; prevTo: string; days: number };

export const OWNER_PERIODS: { key: Exclude<OwnerPeriodKey, "custom">; label: string }[] = [
  { key: "month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "90d", label: "Last 90 days" },
  { key: "year", label: "This year" },
];

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000) + 1;

function monthStart(iso: string, back = 0) {
  const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - back);
  return d.toISOString().slice(0, 10);
}

/** The range from the URL (`period`, or `from` + `to`) and the same-length range just before it, for comparison. */
export function resolveOwnerPeriod(sp: Record<string, unknown>): OwnerPeriod {
  const t = today();
  const key = String(sp.period ?? "");
  let from: string;
  let to = t;
  let k: OwnerPeriodKey = "month";
  let prevFrom: string | null = null;
  let prevTo: string | null = null;
  if (isDate(sp.from) && isDate(sp.to) && !key) {
    [from, to] = sp.from <= sp.to ? [sp.from, sp.to] : [sp.to, sp.from];
    k = "custom";
  } else if (key === "last_month") {
    from = monthStart(t, 1);
    to = addDays(monthStart(t), -1);
    k = "last_month";
    prevFrom = monthStart(t, 2);
    prevTo = addDays(from, -1);
  } else if (key === "90d") {
    from = addDays(t, -89);
    k = "90d";
  } else if (key === "year") {
    from = `${t.slice(0, 4)}-01-01`;
    k = "year";
    prevFrom = `${Number(t.slice(0, 4)) - 1}-01-01`;
    prevTo = `${Number(t.slice(0, 4)) - 1}${t.slice(4)}`;
  } else {
    from = monthStart(t);
    // Same days of last month, for a fair month-to-date comparison.
    prevFrom = monthStart(t, 1);
    prevTo = addDays(prevFrom, daysBetween(from, to) - 1);
    if (prevTo >= from) prevTo = addDays(from, -1);
  }
  const days = daysBetween(from, to);
  return { key: k, from, to, prevFrom: prevFrom ?? addDays(from, -days), prevTo: prevTo ?? addDays(from, -1), days };
}

// ───────────────────────── overview ─────────────────────────

const openInv = sql`(SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE against_type = 'sales_invoice' AND against_id = i.id)`;
const openBill = sql`(SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE against_type = 'purchase_bill' AND against_id = b.id)`;

/** Money and activity totals for one date range. */
function periodTotals(from: string, to: string) {
  return q(sql`SELECT
      (SELECT coalesce(sum(total), 0) FROM sales_invoices WHERE status = 'submitted' AND date BETWEEN ${from}::date AND ${to}::date) AS sales,
      (SELECT coalesce(sum(cost), 0) FROM sales_invoices WHERE status = 'submitted' AND date BETWEEN ${from}::date AND ${to}::date) AS cost,
      (SELECT count(*)::int FROM sales_invoices WHERE status = 'submitted' AND date BETWEEN ${from}::date AND ${to}::date) AS invoices,
      (SELECT count(DISTINCT customer_id)::int FROM sales_invoices WHERE status = 'submitted' AND date BETWEEN ${from}::date AND ${to}::date) AS buying_shops,
      (SELECT coalesce(sum(total), 0) FROM sales_returns WHERE status = 'submitted' AND date BETWEEN ${from}::date AND ${to}::date) AS returns,
      (SELECT coalesce(sum(amount), 0) FROM receipts WHERE status = 'submitted' AND date BETWEEN ${from}::date AND ${to}::date) AS collected,
      (SELECT count(*)::int FROM sales_orders WHERE status = 'submitted' AND date BETWEEN ${from}::date AND ${to}::date) AS orders,
      (SELECT coalesce(sum(total), 0) FROM sales_orders WHERE status = 'submitted' AND date BETWEEN ${from}::date AND ${to}::date) AS order_value,
      (SELECT coalesce(sum(total), 0) FROM purchase_bills WHERE status = 'submitted' AND date BETWEEN ${from}::date AND ${to}::date) AS purchases,
      (SELECT coalesce(sum(amount), 0) FROM supplier_payments WHERE status = 'submitted' AND date BETWEEN ${from}::date AND ${to}::date) AS paid_suppliers,
      (SELECT count(*)::int FROM customers WHERE created_at::date BETWEEN ${from}::date AND ${to}::date) AS new_shops`);
}

export type Totals = {
  sales: number;
  profit: number;
  invoices: number;
  buyingShops: number;
  returns: number;
  collected: number;
  orders: number;
  orderValue: number;
  purchases: number;
  paidSuppliers: number;
  newShops: number;
};
const toTotals = (r: Row = {}): Totals => ({
  sales: n(r.sales),
  profit: n(r.sales) - n(r.cost),
  invoices: i(r.invoices),
  buyingShops: i(r.buying_shops),
  returns: n(r.returns),
  collected: n(r.collected),
  orders: i(r.orders),
  orderValue: n(r.order_value),
  purchases: n(r.purchases),
  paidSuppliers: n(r.paid_suppliers),
  newShops: i(r.new_shops),
});

export async function ownerOverview(p: OwnerPeriod, distributorId: number) {
  await connection();
  const d = today();
  const daily = p.days <= 92;
  const [[cur], [prev], [snap], [aging], trend, months, areas, methods, cash] = await Promise.all([
    periodTotals(p.from, p.to),
    periodTotals(p.prevFrom, p.prevTo),
    // Where the business stands right now.
    q(sql`SELECT
        (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE party_type = 'customer') AS receivable,
        (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE party_type = 'supplier') AS payable,
        (SELECT coalesce(sum(${openBill}), 0) FROM purchase_bills b WHERE b.status = 'submitted' AND coalesce(b.due_date, b.date) < ${d}::date) AS payable_overdue,
        (SELECT coalesce(sum(value), 0) FROM stock_balances) AS stock_value,
        (SELECT coalesce(sum(total), 0) FROM sales_invoices WHERE status = 'submitted' AND date > ${d}::date - 90) AS sales_90,
        (SELECT coalesce(sum(cost), 0) FROM sales_invoices WHERE status = 'submitted' AND date > ${d}::date - 30) AS cost_30,
        (SELECT count(*)::int FROM customers WHERE NOT blocked) AS shops,
        (SELECT count(DISTINCT customer_id)::int FROM sales_invoices WHERE status = 'submitted' AND date > ${d}::date - 30) AS active_shops_30,
        (SELECT count(*)::int FROM sales_orders so WHERE so.status = 'submitted' AND NOT so.closed
          AND EXISTS (SELECT 1 FROM so_lines l WHERE l.so_id = so.id AND l.invoiced_qty < l.qty)) AS orders_open,
        (SELECT coalesce(sum(greatest(l.qty - l.invoiced_qty, 0) * l.rate), 0) FROM so_lines l JOIN sales_orders so ON so.id = l.so_id
          WHERE so.status = 'submitted' AND NOT so.closed) AS orders_open_value,
        (SELECT count(*)::int FROM (SELECT it.id FROM items it LEFT JOIN stock_balances sb ON sb.item_id = it.id
          WHERE it.active AND it.reorder_level > 0 GROUP BY it.id HAVING coalesce(sum(sb.qty), 0) <= it.reorder_level) z) AS low_items`),
    q(sql`SELECT
        coalesce(sum(o) FILTER (WHERE due IS NULL OR due >= ${d}::date), 0) AS not_due,
        coalesce(sum(o) FILTER (WHERE ${d}::date - due BETWEEN 1 AND 15), 0) AS d1_15,
        coalesce(sum(o) FILTER (WHERE ${d}::date - due BETWEEN 16 AND 30), 0) AS d16_30,
        coalesce(sum(o) FILTER (WHERE ${d}::date - due BETWEEN 31 AND 60), 0) AS d31_60,
        coalesce(sum(o) FILTER (WHERE ${d}::date - due > 60), 0) AS d60_plus
      FROM (SELECT i.due_date AS due, ${openInv} AS o FROM sales_invoices i WHERE i.status = 'submitted') x WHERE o > 0`),
    // Sales and collections inside the period: per day for short ranges, per month for long ones.
    daily
      ? q(sql`SELECT g.day::date::text AS key,
          coalesce((SELECT sum(total) FROM sales_invoices WHERE status = 'submitted' AND date = g.day::date), 0) AS sales,
          coalesce((SELECT sum(amount) FROM receipts WHERE status = 'submitted' AND date = g.day::date), 0) AS collected
        FROM generate_series(${p.from}::date, ${p.to}::date, interval '1 day') g(day) ORDER BY 1`)
      : q(sql`SELECT to_char(g.m, 'YYYY-MM') AS key,
          coalesce((SELECT sum(total) FROM sales_invoices WHERE status = 'submitted' AND date >= g.m AND date < g.m + interval '1 month' AND date BETWEEN ${p.from}::date AND ${p.to}::date), 0) AS sales,
          coalesce((SELECT sum(amount) FROM receipts WHERE status = 'submitted' AND date >= g.m AND date < g.m + interval '1 month' AND date BETWEEN ${p.from}::date AND ${p.to}::date), 0) AS collected
        FROM generate_series(date_trunc('month', ${p.from}::date), date_trunc('month', ${p.to}::date), interval '1 month') g(m) ORDER BY 1`),
    // Last 12 months: sales and gross profit.
    q(sql`SELECT to_char(g.m, 'YYYY-MM') AS key,
        coalesce(sum(i.total), 0) AS sales, coalesce(sum(i.total - i.cost), 0) AS profit
      FROM generate_series(date_trunc('month', ${d}::date) - interval '11 months', date_trunc('month', ${d}::date), interval '1 month') g(m)
      LEFT JOIN sales_invoices i ON i.status = 'submitted' AND i.date >= g.m AND i.date < g.m + interval '1 month'
      GROUP BY g.m ORDER BY g.m`),
    // Sales by city (a sub-area counts towards its city).
    q(sql`SELECT coalesce(city.id, 0) AS id, coalesce(city.name, 'No area') AS name, sum(i.total) AS sales, count(DISTINCT i.customer_id)::int AS shops
      FROM sales_invoices i JOIN customers c ON c.id = i.customer_id
        LEFT JOIN territories t ON t.id = c.territory_id
        LEFT JOIN territories city ON city.id = coalesce(t.parent_id, t.id)
      WHERE i.status = 'submitted' AND i.date BETWEEN ${p.from}::date AND ${p.to}::date
      GROUP BY 1, 2 ORDER BY 3 DESC`),
    q(sql`SELECT method, coalesce(sum(amount), 0) AS amount FROM receipts
      WHERE status = 'submitted' AND date BETWEEN ${p.from}::date AND ${p.to}::date GROUP BY method`),
    cashCheck(distributorId, { from: p.from, to: p.to }),
  ]);

  const a = aging ?? {};
  const agingOut = { notDue: n(a.not_due), d1_15: n(a.d1_15), d16_30: n(a.d16_30), d31_60: n(a.d31_60), d60_plus: n(a.d60_plus) };
  const overdue = agingOut.d1_15 + agingOut.d16_30 + agingOut.d31_60 + agingOut.d60_plus;
  const receivable = n(snap.receivable);
  const sales90 = n(snap.sales_90);
  const cost30 = n(snap.cost_30);
  return {
    period: p,
    today: d,
    cur: toTotals(cur),
    prev: toTotals(prev),
    receivable,
    overdue,
    over60: agingOut.d60_plus,
    aging: agingOut,
    payable: n(snap.payable),
    payableOverdue: n(snap.payable_overdue),
    stockValue: n(snap.stock_value),
    /** Days of sales still unpaid (receivable ÷ average daily sales over 90 days). */
    dso: sales90 > 0 ? receivable / (sales90 / 90) : null,
    /** Days the stock would last at the last 30 days' pace (stock value ÷ daily cost of goods sold). */
    stockDays: cost30 > 0 ? n(snap.stock_value) / (cost30 / 30) : null,
    shops: i(snap.shops),
    activeShops30: i(snap.active_shops_30),
    ordersOpen: i(snap.orders_open),
    ordersOpenValue: n(snap.orders_open_value),
    lowItems: i(snap.low_items),
    trendDaily: daily,
    trend: trend.map((r) => ({ key: String(r.key), sales: n(r.sales), collected: n(r.collected) })),
    months: months.map((r) => ({ key: String(r.key), sales: n(r.sales), profit: n(r.profit) })),
    areas: areas.map((r) => ({ id: i(r.id), name: String(r.name), sales: n(r.sales), shops: i(r.shops) })),
    methods: Object.fromEntries(methods.map((r) => [String(r.method), n(r.amount)])) as Partial<Record<"cash" | "bank" | "cheque", number>>,
    riderCash: { pending: cash.totals.pending, late: cash.totals.late, lateAmount: cash.totals.lateAmount },
  };
}
export type OwnerOverview = Awaited<ReturnType<typeof ownerOverview>>;

// ───────────────────────── team ─────────────────────────

export type RepRow = {
  id: number;
  name: string;
  active: boolean;
  areas: string | null;
  shops: number;
  shopsOrdered: number;
  orders: number;
  orderValue: number;
  sales: number;
  profit: number;
  collected: number;
  returns: number;
  flagged: number;
  outstanding: number;
  overdue: number;
  lastOrder: string | null;
  daysWorked: number;
};

export type RiderRow = {
  id: number;
  name: string;
  status: string;
  assigned: number;
  delivered: number;
  partial: number;
  failed: number;
  open: number;
  deliveredValue: number;
  avgMinutes: number | null;
  collected: number;
  pending: number;
  late: number;
  lastStop: string | null;
};

export type OfficeRow = { id: number; name: string; role: Role; status: string; actions: number; documents: number; lastAction: string | null; lastLogin: string | null };

export async function ownerTeam(p: OwnerPeriod, distributorId: number) {
  await connection();
  const d = today();
  const range = sql`BETWEEN ${p.from}::date AND ${p.to}::date`;
  const [reps, daily, riderStats, actions, logins, cash] = await Promise.all([
    q(sql`SELECT sp.id, sp.name, sp.active,
        (SELECT string_agg(t.name, ', ' ORDER BY t.name) FROM salesperson_territories st JOIN territories t ON t.id = st.territory_id WHERE st.salesperson_id = sp.id) AS areas,
        (SELECT count(*)::int FROM customers c WHERE ${coversShop(sql`sp.id`)}) AS shops,
        (SELECT count(DISTINCT so.customer_id)::int FROM sales_orders so WHERE so.salesperson_id = sp.id AND so.status = 'submitted' AND so.date ${range}) AS shops_ordered,
        (SELECT count(*)::int FROM sales_orders so WHERE so.salesperson_id = sp.id AND so.status = 'submitted' AND so.date ${range}) AS orders,
        (SELECT coalesce(sum(so.total), 0) FROM sales_orders so WHERE so.salesperson_id = sp.id AND so.status = 'submitted' AND so.date ${range}) AS order_value,
        (SELECT count(DISTINCT so.date)::int FROM sales_orders so WHERE so.salesperson_id = sp.id AND so.status = 'submitted' AND so.date ${range}) AS days_worked,
        (SELECT count(*)::int FROM sales_orders so WHERE so.salesperson_id = sp.id AND so.status = 'submitted' AND so.loc_flag IS NOT NULL AND so.date ${range}) AS flagged,
        (SELECT max(so.date)::text FROM sales_orders so WHERE so.salesperson_id = sp.id AND so.status = 'submitted') AS last_order,
        (SELECT coalesce(sum(i.total), 0) FROM sales_invoices i WHERE i.salesperson_id = sp.id AND i.status = 'submitted' AND i.date ${range}) AS sales,
        (SELECT coalesce(sum(i.total - i.cost), 0) FROM sales_invoices i WHERE i.salesperson_id = sp.id AND i.status = 'submitted' AND i.date ${range}) AS profit,
        (SELECT coalesce(sum(r.total), 0) FROM sales_returns r JOIN sales_invoices i ON i.id = r.invoice_id
          WHERE i.salesperson_id = sp.id AND r.status = 'submitted' AND r.date ${range}) AS returns,
        (SELECT coalesce(sum(r.amount), 0) FROM receipts r WHERE r.salesperson_id = sp.id AND r.status = 'submitted' AND r.date ${range}) AS collected,
        (SELECT coalesce(sum(pl.amount), 0) FROM party_ledger pl JOIN customers c ON c.id = pl.party_id
          WHERE pl.party_type = 'customer' AND ${coversShop(sql`sp.id`)}) AS outstanding,
        (SELECT coalesce(sum(${openInv}), 0) FROM sales_invoices i JOIN customers c ON c.id = i.customer_id
          WHERE i.status = 'submitted' AND i.due_date < ${d}::date AND ${coversShop(sql`sp.id`)}) AS overdue
      FROM salespersons sp WHERE 'salesperson' = ANY(sp.roles)
      ORDER BY sp.active DESC, sp.name`),
    // Booked order value per day, all salespeople together (for the trend).
    q(sql`SELECT g.day::date::text AS key, coalesce(sum(so.total), 0) AS value, count(so.id)::int AS orders
      FROM generate_series(${p.days <= 92 ? p.from : addDays(p.to, -89)}::date, ${p.to}::date, interval '1 day') g(day)
      LEFT JOIN sales_orders so ON so.status = 'submitted' AND so.date = g.day::date AND so.salesperson_id IS NOT NULL
      GROUP BY g.day ORDER BY 1`),
    q(sql`SELECT d.assigned_to AS id,
        count(*) FILTER (WHERE d.status <> 'cancelled')::int AS assigned,
        count(*) FILTER (WHERE d.status = 'delivered')::int AS delivered,
        count(*) FILTER (WHERE d.status = 'partial')::int AS partial,
        count(*) FILTER (WHERE d.status = 'failed')::int AS failed,
        coalesce(sum(i.total) FILTER (WHERE d.status IN ('delivered', 'partial')), 0) AS delivered_value,
        avg(extract(epoch FROM (d.completed_at - d.started_at)) / 60) FILTER (WHERE d.started_at IS NOT NULL AND d.completed_at IS NOT NULL AND d.status <> 'cancelled') AS avg_minutes,
        max(d.completed_at) AS last_stop
      FROM deliveries d LEFT JOIN sales_invoices i ON i.id = d.invoice_id AND i.status = 'submitted'
      WHERE d.assigned_at::date ${range}
      GROUP BY d.assigned_to`),
    q(sql`SELECT actor_id AS id, count(*)::int AS actions,
        count(*) FILTER (WHERE action = 'submitted')::int AS documents,
        max(at) AS last_action
      FROM activity_log WHERE actor_id IS NOT NULL AND at::date ${range} GROUP BY actor_id`),
    authDb
      .select({ id: users.id, name: users.name, role: users.role, roles: users.roles, status: users.status, lastLoginAt: users.lastLoginAt, salespersonId: users.salespersonId })
      .from(users)
      .where(and(eq(users.distributorId, distributorId))),
    cashCheck(distributorId, { from: p.from, to: p.to }),
  ]);
  // Deliveries still open right now, whatever the period.
  const openNow = await q(sql`SELECT assigned_to AS id, count(*)::int AS open FROM deliveries WHERE status IN ('assigned', 'out') GROUP BY assigned_to`);

  const statsBy = new Map(riderStats.map((r) => [i(r.id), r]));
  const openBy = new Map(openNow.map((r) => [i(r.id), i(r.open)]));
  const cashBy = new Map(cash.men.map((m) => [m.id, m]));
  const actBy = new Map(actions.map((r) => [i(r.id), r]));
  const rolesOf = (u: (typeof logins)[number]) => normRoles(u.roles?.length ? u.roles : [u.role]);

  const riderIds = new Set([...logins.filter((u) => rolesOf(u).includes("delivery")).map((u) => u.id), ...statsBy.keys()]);
  const riders: RiderRow[] = [...riderIds].map((id) => {
    const u = logins.find((x) => x.id === id);
    const st = statsBy.get(id) ?? {};
    const c = cashBy.get(id);
    return {
      id,
      name: u?.name ?? "Former rider",
      status: u?.status ?? "disabled",
      assigned: i(st.assigned),
      delivered: i(st.delivered),
      partial: i(st.partial),
      failed: i(st.failed),
      open: openBy.get(id) ?? 0,
      deliveredValue: n(st.delivered_value),
      avgMinutes: st.avg_minutes == null ? null : Number(st.avg_minutes),
      collected: c?.collected ?? 0,
      pending: c?.pending ?? 0,
      late: c?.late ?? 0,
      lastStop: st.last_stop ? new Date(st.last_stop as string).toISOString() : null,
    };
  });
  riders.sort((x, y) => y.delivered + y.partial - (x.delivered + x.partial) || x.name.localeCompare(y.name));

  const office: OfficeRow[] = logins
    .filter((u) => rolesOf(u).includes("admin"))
    .map((u) => {
      const a = actBy.get(u.id) ?? {};
      return {
        id: u.id,
        name: u.name,
        role: "admin" as Role,
        status: u.status,
        actions: i(a.actions),
        documents: i(a.documents),
        lastAction: a.last_action ? new Date(a.last_action as string).toISOString() : null,
        lastLogin: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      };
    })
    .sort((x, y) => y.actions - x.actions);

  const repRows: RepRow[] = reps.map((r) => ({
    id: i(r.id),
    name: String(r.name),
    active: Boolean(r.active),
    areas: s(r.areas),
    shops: i(r.shops),
    shopsOrdered: i(r.shops_ordered),
    orders: i(r.orders),
    orderValue: n(r.order_value),
    sales: n(r.sales),
    profit: n(r.profit),
    collected: n(r.collected),
    returns: n(r.returns),
    flagged: i(r.flagged),
    outstanding: n(r.outstanding),
    overdue: n(r.overdue),
    lastOrder: s(r.last_order),
    daysWorked: i(r.days_worked),
  }));

  const loginCount = (role: Role) => logins.filter((u) => u.status !== "disabled" && rolesOf(u).includes(role)).length;
  return {
    period: p,
    reps: repRows,
    riders,
    office,
    orderTrend: daily.map((r) => ({ key: String(r.key), value: n(r.value), orders: i(r.orders) })),
    headcount: {
      salesperson: loginCount("salesperson"),
      delivery: loginCount("delivery"),
      admin: loginCount("admin"),
      neverSignedIn: logins.filter((u) => u.status === "invited").length,
    },
  };
}
export type OwnerTeam = Awaited<ReturnType<typeof ownerTeam>>;

// ───────────────────────── products & shops ─────────────────────────

export async function ownerProducts(p: OwnerPeriod) {
  await connection();
  const d = today();
  const range = sql`BETWEEN ${p.from}::date AND ${p.to}::date`;
  const lineCost = sql`coalesce((SELECT sum(a.qty * a.cost_rate) FROM invoice_line_allocations a WHERE a.invoice_line_id = l.id), 0)`;
  const [items, slow, [stock], bySupplier, expiring, returns, customers, quiet, types, newShops] = await Promise.all([
    q(sql`SELECT it.id, it.name, it.code, it.pcs_per_carton AS ppc, sum(l.amount) AS sales, sum(l.qty)::int AS qty, sum(${lineCost}) AS cost,
        count(DISTINCT i.customer_id)::int AS shops
      FROM invoice_lines l JOIN sales_invoices i ON i.id = l.invoice_id JOIN items it ON it.id = l.item_id
      WHERE i.status = 'submitted' AND i.date ${range}
      GROUP BY it.id ORDER BY sales DESC LIMIT 12`),
    // Stock that hasn't sold in 60 days.
    q(sql`SELECT it.id, it.name, it.code, it.pcs_per_carton AS ppc, sum(sb.qty)::int AS qty, sum(sb.value) AS value,
        (SELECT max(i.date)::text FROM invoice_lines l JOIN sales_invoices i ON i.id = l.invoice_id WHERE l.item_id = it.id AND i.status = 'submitted') AS last_sold
      FROM stock_balances sb JOIN items it ON it.id = sb.item_id
      WHERE sb.qty > 0 AND NOT EXISTS (SELECT 1 FROM invoice_lines l JOIN sales_invoices i ON i.id = l.invoice_id
        WHERE l.item_id = it.id AND i.status = 'submitted' AND i.date > ${d}::date - 60)
      GROUP BY it.id HAVING sum(sb.value) > 0 ORDER BY value DESC LIMIT 10`),
    q(sql`SELECT
        (SELECT coalesce(sum(value), 0) FROM stock_balances) AS value,
        (SELECT count(DISTINCT item_id)::int FROM stock_balances WHERE qty > 0) AS in_stock,
        (SELECT count(*)::int FROM items it WHERE it.active AND NOT EXISTS (SELECT 1 FROM stock_balances sb WHERE sb.item_id = it.id AND sb.qty > 0)) AS out_of_stock,
        (SELECT count(*)::int FROM (SELECT it.id FROM items it LEFT JOIN stock_balances sb ON sb.item_id = it.id
          WHERE it.active AND it.reorder_level > 0 GROUP BY it.id HAVING coalesce(sum(sb.qty), 0) <= it.reorder_level) z) AS low,
        (SELECT coalesce(sum(sb.value), 0) FROM stock_balances sb WHERE sb.qty > 0 AND NOT EXISTS (SELECT 1 FROM invoice_lines l JOIN sales_invoices i ON i.id = l.invoice_id
          WHERE l.item_id = sb.item_id AND i.status = 'submitted' AND i.date > ${d}::date - 60)) AS slow_value`),
    q(sql`SELECT coalesce(su.id, 0) AS id, coalesce(su.name, 'Other') AS name, sum(sb.value) AS value
      FROM stock_balances sb JOIN items it ON it.id = sb.item_id LEFT JOIN suppliers su ON su.id = it.supplier_id
      WHERE sb.qty > 0 GROUP BY 1, 2 HAVING sum(sb.value) > 0 ORDER BY 3 DESC LIMIT 8`),
    // Batches expiring in the next 90 days, valued at the item's rate in that warehouse.
    q(sql`SELECT it.name AS item, b.batch_no, b.expiry_date::text AS expiry, (b.expiry_date - ${d}::date) AS days_left,
        sum(bb.qty)::int AS qty, it.pcs_per_carton AS ppc,
        sum(bb.qty * coalesce((SELECT sb.valuation_rate FROM stock_balances sb WHERE sb.item_id = bb.item_id AND sb.warehouse_id = bb.warehouse_id), 0)) AS value
      FROM batch_balances bb JOIN batches b ON b.id = bb.batch_id JOIN items it ON it.id = bb.item_id
      WHERE bb.qty > 0 AND b.expiry_date IS NOT NULL AND b.expiry_date <= ${d}::date + 90
      GROUP BY it.name, b.batch_no, b.expiry_date, it.pcs_per_carton ORDER BY b.expiry_date, value DESC LIMIT 10`),
    q(sql`SELECT reason, count(*)::int AS n, coalesce(sum(total), 0) AS value FROM sales_returns
      WHERE status = 'submitted' AND date ${range} GROUP BY reason ORDER BY value DESC`),
    q(sql`SELECT c.id, c.name, c.customer_type AS type, sum(i.total) AS sales, sum(i.total - i.cost) AS profit, count(*)::int AS invoices,
        (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE party_type = 'customer' AND party_id = c.id) AS owes,
        max(i.date)::text AS last_bill
      FROM sales_invoices i JOIN customers c ON c.id = i.customer_id
      WHERE i.status = 'submitted' AND i.date ${range}
      GROUP BY c.id ORDER BY sales DESC LIMIT 10`),
    // Shops that bought in the 90 days before the last 30, but nothing in the last 30.
    q(sql`SELECT c.id, c.name, max(i.date)::text AS last_bill, sum(i.total) AS sales_before,
        (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE party_type = 'customer' AND party_id = c.id) AS owes
      FROM customers c JOIN sales_invoices i ON i.customer_id = c.id AND i.status = 'submitted' AND i.date > ${d}::date - 120
      WHERE NOT c.blocked
      GROUP BY c.id HAVING max(i.date) <= ${d}::date - 30 ORDER BY sales_before DESC LIMIT 10`),
    q(sql`SELECT coalesce(nullif(trim(c.customer_type), ''), 'Other') AS type, sum(i.total) AS sales, count(DISTINCT c.id)::int AS shops
      FROM sales_invoices i JOIN customers c ON c.id = i.customer_id
      WHERE i.status = 'submitted' AND i.date ${range} GROUP BY 1 ORDER BY 2 DESC LIMIT 6`),
    q(sql`SELECT to_char(g.m, 'YYYY-MM') AS key, count(c.id)::int AS n
      FROM generate_series(date_trunc('month', ${d}::date) - interval '11 months', date_trunc('month', ${d}::date), interval '1 month') g(m)
      LEFT JOIN customers c ON c.created_at >= g.m AND c.created_at < g.m + interval '1 month'
      GROUP BY g.m ORDER BY g.m`),
  ]);
  return {
    period: p,
    items: items.map((r) => ({ id: i(r.id), name: String(r.name), code: String(r.code), ppc: i(r.ppc) || 1, sales: n(r.sales), qty: i(r.qty), profit: n(r.sales) - n(r.cost), shops: i(r.shops) })),
    slow: slow.map((r) => ({ id: i(r.id), name: String(r.name), code: String(r.code), ppc: i(r.ppc) || 1, qty: i(r.qty), value: n(r.value), lastSold: s(r.last_sold) })),
    stock: { value: n(stock.value), inStock: i(stock.in_stock), outOfStock: i(stock.out_of_stock), low: i(stock.low), slowValue: n(stock.slow_value) },
    bySupplier: bySupplier.map((r) => ({ id: i(r.id), name: String(r.name), value: n(r.value) })),
    expiring: expiring.map((r) => ({ item: String(r.item), batch: String(r.batch_no), expiry: String(r.expiry), daysLeft: i(r.days_left), qty: i(r.qty), ppc: i(r.ppc) || 1, value: n(r.value) })),
    returns: returns.map((r) => ({ reason: String(r.reason), count: i(r.n), value: n(r.value) })),
    customers: customers.map((r) => ({ id: i(r.id), name: String(r.name), type: s(r.type), sales: n(r.sales), profit: n(r.profit), invoices: i(r.invoices), owes: n(r.owes), lastBill: s(r.last_bill) })),
    quiet: quiet.map((r) => ({ id: i(r.id), name: String(r.name), lastBill: s(r.last_bill), salesBefore: n(r.sales_before), owes: n(r.owes) })),
    types: types.map((r) => ({ type: String(r.type), sales: n(r.sales), shops: i(r.shops) })),
    newShops: newShops.map((r) => ({ key: String(r.key), n: i(r.n) })),
  };
}
export type OwnerProducts = Awaited<ReturnType<typeof ownerProducts>>;
