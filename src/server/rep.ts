import "server-only";
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { customers, salesOrders } from "@/db/schema";
import { distanceM, FAR_FROM_SHOP_M, fmtDistance, gpsProblem, looksRound } from "@/lib/location";
import type { SessionUser } from "./auth/session";
import { logDoc } from "./activity";
import { deleteDraft } from "./drafts";
import { coversShop } from "./coverage";
import { saveCustomer, saveItem } from "./masters";
import { badgeFor, formOptions, soProgressSql } from "./queries";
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
        (SELECT count(*)::int FROM customers c WHERE ${coversShop(sp)} AND NOT c.blocked) AS shops,
        (SELECT count(DISTINCT customer_id)::int FROM sales_orders WHERE status = 'submitted' AND salesperson_id = ${sp} AND date >= ${monthStart} AND date <= ${d}) AS shops_ordered,
        (SELECT coalesce(sum(pl.amount), 0) FROM party_ledger pl JOIN customers c ON c.id = pl.party_id
          WHERE pl.party_type = 'customer' AND ${coversShop(sp)}) AS owed`),
    // His shops' bills that are past due: what to chase.
    q(sql`SELECT i.id, i.no, c.id AS customer_id, c.name AS customer, (${d}::date - i.due_date) AS days, ${openInv} AS open
      FROM sales_invoices i JOIN customers c ON c.id = i.customer_id
      WHERE i.status = 'submitted' AND ${coversShop(sp)} AND i.due_date < ${d} AND ${openInv} > 0
      ORDER BY i.due_date LIMIT 6`),
    q(sql`SELECT d.id, d.no, d.date::text, d.status, d.closed, d.total, c.name AS party,
        ${soProgressSql(sql`d.id`)}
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
      ${soProgressSql(sql`d.id`)}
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
      d.loc_type, d.lat, d.lng, d.loc_accuracy_m, d.loc_captured_at, d.loc_text, d.loc_flag,
      ${soProgressSql(sql`d.id`)}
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
    /** Where it was booked. The admin-only flag is left out. */
    location: { loc_type: head.loc_type, lat: head.lat, lng: head.lng, loc_accuracy_m: head.loc_accuracy_m, loc_captured_at: head.loc_captured_at, loc_text: head.loc_text },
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
    WHERE ${coversShop(sp)} ORDER BY c.name`);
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

/** Pick-lists for the order form: the same as the admin's (stock, batches, warehouses), but only this rep's shops and no cost prices or suppliers. */
export async function repFormOptions(sp: number, me: { name: string }) {
  const [all, customers] = await Promise.all([
    formOptions(),
    q<{ id: number; name: string; credit_limit: string | null; credit_days: number; balance: string; awh_pct: string; customer_type: string | null }>(
      sql`SELECT c.id, c.name, c.credit_limit, c.credit_days, c.awh_pct, c.customer_type,
            (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE party_type = 'customer' AND party_id = c.id) AS balance
          FROM customers c WHERE NOT c.blocked AND ${coversShop(sp)} ORDER BY c.name`,
    ),
  ]);
  return {
    items: all.items.map((i) => ({ ...i, buy_rate: 0 })),
    customers: customers.map((c) => ({
      id: c.id,
      name: c.name,
      awh_pct: n(c.awh_pct),
      customer_type: c.customer_type,
      salesperson_id: sp,
      credit_limit: c.credit_limit === null ? null : n(c.credit_limit),
      credit_days: Number(c.credit_days),
      balance: n(c.balance),
    })),
    suppliers: [] as { id: number; name: string }[],
    warehouses: all.warehouses,
    salespersons: [{ id: sp, name: me.name }],
    territories: await repAreas(sp),
    stock: all.stock,
    batches: all.batches,
    customerTypes: all.customerTypes,
    allBatches: all.allBatches,
  };
}

const optNum = z.union([z.string(), z.number()]).optional().nullable();

/** Where the order was taken: the phone's GPS reading, or a typed location ("Other"). */
const orderLocation = z.discriminatedUnion(
  "type",
  [
    z.object({
      type: z.literal("gps"),
      lat: z.coerce.number(),
      lng: z.coerce.number(),
      accuracy: z.coerce.number(),
      /** Reading time from the phone (ms since 1970). */
      capturedAt: z.coerce.number(),
    }),
    z.object({
      type: z.literal("manual"),
      text: z.string({ error: "Type the location" }).trim().min(3, "Type the location").max(300, "Location is too long"),
    }),
  ],
  { error: "Add the order location" },
);

const repOrderInput = z.object({
  customerId: z.coerce.number().int().positive("Choose a shop"),
  location: orderLocation,
  warehouseId: optNum,
  date: z.string().optional().nullable(),
  remarks: z.string().trim().max(500).optional().nullable(),
  lines: z
    .array(
      z.object({
        itemId: z.coerce.number().int().positive(),
        qty: z.coerce.number().int("Qty must be whole pieces").positive("Qty must be more than 0"),
        batchId: optNum,
        tp: optNum,
        discPct: optNum,
        taxPct: optNum,
        awhPct: optNum,
        bonusQty: optNum,
      }),
    )
    .min(1, "Add at least one item")
    .max(100),
});

/**
 * A salesperson books an order for one of their own shops, with the same line options as the admin (batch, bonus,
 * T.P, discount, taxes, warehouse). It is confirmed straight away (credit is checked) but never invoiced here: the
 * admin makes the invoice. If confirming fails, nothing is left behind.
 */
export async function createRepOrder(user: SessionUser, input: unknown): Promise<{ id: number; no: string }> {
  const sp = repId(user);
  const v = repOrderInput.parse(input);

  const [shop] = await qa<{ id: number; lat: string | null; lng: string | null }>(
    sql`SELECT c.id, c.lat, c.lng FROM customers c WHERE c.id = ${v.customerId} AND ${coversShop(sp)}`,
  );
  if (!shop) throw new DomainError("That shop is not on your list");
  const loc = await checkOrderLocation(sp, shop, v.location);

  // Items must be active; T.P defaults to the item's.
  const ids = [...new Set(v.lines.map((l) => l.itemId))];
  const items = await qa<{ id: number; sell_rate: string }>(sql`SELECT id, sell_rate FROM items WHERE active AND id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
  const rateOf = new Map(items.map((i) => [i.id, n(i.sell_rate)]));
  if (ids.some((i) => !rateOf.has(i))) throw new DomainError("One of the items is no longer available");

  // The warehouse picked on the form, else the main godown.
  const whId = Number(v.warehouseId) || 0;
  const [wh] = await qa<{ id: number }>(
    sql`SELECT id FROM warehouses WHERE active ORDER BY (id = ${whId}) DESC, (kind = 'godown') DESC, id LIMIT 1`,
  );
  if (!wh) throw new DomainError("No warehouse is set up yet. Ask your administrator.");

  const so = await createSalesOrder({
    customerId: v.customerId,
    salespersonId: sp,
    warehouseId: wh.id,
    ...(v.date ? { date: v.date } : {}),
    remarks: v.remarks || null,
    lines: v.lines.map((l) => ({
      itemId: l.itemId,
      qty: l.qty,
      batchId: l.batchId || null,
      tp: l.tp === undefined || l.tp === null || l.tp === "" ? rateOf.get(l.itemId)! : l.tp,
      discPct: l.discPct ?? undefined,
      taxPct: l.taxPct ?? undefined,
      awhPct: l.awhPct ?? undefined,
      bonusQty: l.bonusQty ?? undefined,
    })),
  });
  try {
    await db.update(salesOrders).set(loc.cols).where(eq(salesOrders.id, so.id));
    await submitSalesOrder(so.id);
  } catch (e) {
    await deleteDraft("sales_order", so.id).catch(() => undefined);
    throw e;
  }
  // First good GPS order at a shop pins the shop's location; later orders are measured against it.
  if (loc.pinShop) await db.update(customers).set(loc.pinShop).where(and(eq(customers.id, shop.id), isNull(customers.lat)));
  await logDoc("submitted", "sales_order", so.id, undefined, `New order booked by ${user.name} (salesperson)${loc.cols.locFlag ? `. Location: ${loc.cols.locFlag}` : ""}`);
  return { id: so.id, no: so.no };
}


/**
 * Checks the order location. A GPS reading that is old, inaccurate or outside Pakistan is refused. Anything that
 * only looks suspicious is flagged for the admin, and the order still goes through.
 */
async function checkOrderLocation(sp: number, shop: { lat: string | null; lng: string | null }, l: z.infer<typeof orderLocation>) {
  if (l.type === "manual") return { cols: { locType: "manual" as const, locText: l.text, lat: null, lng: null, locAccuracyM: null, locCapturedAt: null, locFlag: null }, pinShop: null };
  const problem = gpsProblem(l, Date.now());
  if (problem) throw new DomainError(problem);
  const lat = Math.round(l.lat * 1e6) / 1e6;
  const lng = Math.round(l.lng * 1e6) / 1e6;
  const flags: string[] = [];
  if (shop.lat !== null && shop.lng !== null) {
    const far = distanceM({ lat, lng }, { lat: Number(shop.lat), lng: Number(shop.lng) });
    if (far > FAR_FROM_SHOP_M) flags.push(`Far from shop (${fmtDistance(far)})`);
  }
  if (looksRound(lat, lng)) flags.push("Location looks typed in (round numbers)");
  const [last] = await qa<{ lat: string; lng: string }>(
    sql`SELECT lat, lng FROM sales_orders WHERE salesperson_id = ${sp} AND loc_type = 'gps' ORDER BY id DESC LIMIT 1`,
  );
  if (last && Number(last.lat) === lat && Number(last.lng) === lng) flags.push("Exactly the same point as the last order");
  const locFlag = flags.length ? flags.join("; ") : null;
  return {
    cols: { locType: "gps" as const, lat: lat.toFixed(6), lng: lng.toFixed(6), locAccuracyM: Math.round(l.accuracy), locCapturedAt: new Date(l.capturedAt), locText: null, locFlag },
    pinShop: shop.lat === null && !locFlag ? { lat: lat.toFixed(6), lng: lng.toFixed(6) } : null,
  };
}

// ───────────────────────── shops & items added by a salesperson ─────────────────────────

/** The areas a salesperson covers (assigned ones and their sub-areas), plus the main areas above them for the picker. */
export async function repAreas(sp: number) {
  return q<{ id: number; name: string; parent_id: number | null }>(sql`
    SELECT t.id, t.name, t.parent_id FROM territories t
    WHERE EXISTS (SELECT 1 FROM salesperson_territories st WHERE st.salesperson_id = ${sp} AND st.territory_id IN (t.id, t.parent_id))
      OR t.id IN (SELECT tt.parent_id FROM salesperson_territories st JOIN territories tt ON tt.id = st.territory_id
        WHERE st.salesperson_id = ${sp} AND tt.parent_id IS NOT NULL)
    ORDER BY t.name`);
}

/** What a salesperson may fill in for a new shop. Credit terms are the admin's call. */
const repShopInput = z.object({
  name: z.string(),
  customerType: z.string(),
  ownerName: z.string(),
  phone: z.string(),
  address: z.string(),
  licenseNo: z.string().optional().nullable(),
  cnic: z.string().optional().nullable(),
  territoryId: z.union([z.string(), z.number()]).optional().nullable(),
});

/**
 * A salesperson adds a shop. It must be in one of their areas (so it shows on their list); a salesperson with no
 * areas gets it linked to them directly. It starts as cash only until the admin sets its credit terms.
 */
export async function createRepShop(user: SessionUser, input: unknown) {
  const sp = repId(user);
  const v = repShopInput.parse(input);
  const areaId = Number(v.territoryId) || null;
  const [{ has }] = await qa<{ has: boolean }>(sql`SELECT EXISTS (SELECT 1 FROM salesperson_territories WHERE salesperson_id = ${sp}) AS has`);
  if (has) {
    if (!areaId) throw new DomainError("Pick the area this shop is in");
    const [ok] = await qa(sql`SELECT 1 FROM territories t WHERE t.id = ${areaId} AND EXISTS (SELECT 1 FROM salesperson_territories st
      WHERE st.salesperson_id = ${sp} AND st.territory_id IN (t.id, t.parent_id))`);
    if (!ok) throw new DomainError("Pick one of your own areas (or a sub-area of one)");
  }
  const shop = await saveCustomer({ ...v, territoryId: has ? areaId : null, creditLimit: 0, creditDays: 0 });
  if (!has) await db.update(customers).set({ salespersonId: sp }).where(eq(customers.id, shop.id));
  return shop;
}

/** What a salesperson may fill in for a new item. No buying cost; the admin completes it later. */
const repItemInput = z.object({
  name: z.string(),
  genericName: z.string().optional().nullable(),
  pcsPerCarton: z.union([z.string(), z.number()]).optional().nullable(),
  sellRate: z.union([z.string(), z.number()]).optional().nullable(),
  hasBatch: z.coerce.boolean().default(true),
});

export async function createRepItem(user: SessionUser, input: unknown) {
  repId(user);
  const v = repItemInput.parse(input);
  return saveItem({ ...v, pcsPerCarton: Number(v.pcsPerCarton) || 1, sellRate: Number(v.sellRate) || 0, active: true });
}
