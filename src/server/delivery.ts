import "server-only";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { z } from "zod";
import { authDb, db } from "@/db";
import { customers, deliveries, deliveryLines, invoiceLines, salesInvoices, salesOrders, soLines, users, warehouses } from "@/db/schema";
import { isShortReason, SHORT_REASONS, type DeliveryStatus, type ManState } from "@/lib/delivery-meta";
import { logActivity, logDoc } from "./activity";
import type { SessionUser } from "./auth/session";
import { toReceiveSql } from "./collector";
import { deleteDraft } from "./drafts";
import { notifyUser } from "./notify";
import {
  cancelSalesReturn,
  createSalesInvoice,
  createSalesReturn,
  invoiceOutstanding,
  submitSalesInvoice,
  submitSalesReturn,
} from "./selling";
import { assert, DomainError, m, round2, today, toNum } from "./util";

/**
 * Deliveries: the admin hands work to a delivery man, he delivers it and reports back, and the books follow.
 *
 *  - An ORDER stop (a confirmed sales order, not invoiced yet): he says what reached the shop and what money he
 *    took, and the sales invoice + receipt are created from that.
 *  - An INVOICE stop (an invoice the admin already made, goods not delivered yet): stock already left, so he
 *    says what reached the shop. Goods that came back are put right with a sales return, and money he took is
 *    recorded as a receipt against that invoice.
 *
 * Nothing delivered at all creates no invoice, return or receipt: the stop is marked "not delivered" and the work
 * stays open so the admin can send it out again.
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
const iso = (v: unknown) => (v ? new Date(v as string | Date).toISOString() : null);
const rs = (v: number) => `Rs ${v.toLocaleString("en-PK")}`;

// ───────────────────────── admin: hand out + watch ─────────────────────────

/** Active delivery logins of this distributor. */
export async function deliveryMen(distributorId: number) {
  return authDb
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.distributorId, distributorId), sql`'delivery' = ANY(${users.roles})`, eq(users.status, "active")))
    .orderBy(users.name);
}

/** Submitted orders with goods still to deliver (and invoice) that no delivery man has right now. */
export async function readyOrders() {
  const rows = await q(sql`SELECT so.id, so.no, so.date::text, c.id AS customer_id, c.name AS customer, c.address, t.name AS territory,
      w.id AS wh_id, w.name AS wh, sp.name AS salesperson,
      coalesce((SELECT sum(greatest(l.qty - l.invoiced_qty, 0) * l.rate) FROM so_lines l WHERE l.so_id = so.id), 0) AS pending_amt
    FROM sales_orders so JOIN customers c ON c.id = so.customer_id JOIN warehouses w ON w.id = so.warehouse_id
      LEFT JOIN territories t ON t.id = c.territory_id LEFT JOIN salespersons sp ON sp.id = so.salesperson_id
    WHERE so.status = 'submitted' AND NOT so.closed
      AND EXISTS (SELECT 1 FROM so_lines l WHERE l.so_id = so.id AND l.invoiced_qty < l.qty)
      AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.so_id = so.id AND d.status IN ('assigned', 'out'))
    ORDER BY so.date, so.id LIMIT 200`);
  return rows.map((r) => ({
    id: Number(r.id),
    no: String(r.no),
    date: String(r.date),
    customer: String(r.customer),
    address: (r.address as string | null) ?? null,
    territory: (r.territory as string | null) ?? null,
    warehouseId: Number(r.wh_id),
    warehouse: String(r.wh),
    salesperson: (r.salesperson as string | null) ?? null,
    amount: n(r.pending_amt),
  }));
}

/** Submitted invoices whose goods have not been delivered yet and that no delivery man has right now. */
export async function readyInvoices() {
  const rows = await q(sql`SELECT i.id, i.no, i.date::text, c.name AS customer, c.address, t.name AS territory, w.id AS wh_id, w.name AS wh,
      sp.name AS salesperson, so.no AS so_no,
      (SELECT coalesce(sum((il.qty - il.returned_qty) * il.rate), 0) FROM invoice_lines il WHERE il.invoice_id = i.id) AS goods,
      (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE against_type = 'sales_invoice' AND against_id = i.id) AS open
    FROM sales_invoices i JOIN customers c ON c.id = i.customer_id JOIN warehouses w ON w.id = i.warehouse_id
      LEFT JOIN territories t ON t.id = c.territory_id LEFT JOIN salespersons sp ON sp.id = i.salesperson_id LEFT JOIN sales_orders so ON so.id = i.so_id
    WHERE i.status = 'submitted' AND i.delivered_at IS NULL
      AND EXISTS (SELECT 1 FROM invoice_lines il WHERE il.invoice_id = i.id AND il.qty > il.returned_qty)
      AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.invoice_id = i.id AND d.status IN ('assigned', 'out'))
    ORDER BY i.date, i.id LIMIT 200`);
  return rows.map((r) => ({
    id: Number(r.id),
    no: String(r.no),
    date: String(r.date),
    customer: String(r.customer),
    address: (r.address as string | null) ?? null,
    territory: (r.territory as string | null) ?? null,
    warehouseId: Number(r.wh_id),
    warehouse: String(r.wh),
    salesperson: (r.salesperson as string | null) ?? null,
    orderNo: (r.so_no as string | null) ?? null,
    amount: n(r.goods),
    open: n(r.open),
  }));
}

export type BoardRow = {
  id: number;
  kind: "order" | "invoice";
  status: DeliveryStatus;
  manId: number;
  man: string;
  soId: number | null;
  soNo: string | null;
  customer: string;
  address: string | null;
  warehouse: string;
  invoiceId: number | null;
  invoiceNo: string | null;
  planned: number;
  billed: number;
  /** Goods that did not reach the shop (value at the invoice / order rate). */
  returned: number;
  /** Per item, for finished stops: what was planned, what reached the shop, and why not. */
  lines: { item: string; planned: number; delivered: number; reason: string | null }[];
  collected: number;
  /** Money he took that the office has not booked as a receipt yet. */
  toReceive: number;
  payMethod: string | null;
  note: string | null;
  assignedAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

export type ManRow = {
  id: number;
  name: string;
  state: ManState;
  /** Stops still to do (assigned + out). */
  toGo: number;
  out: number;
  done: number;
  collected: number;
  lastAt: string | null;
};

const plannedSql = sql`coalesce((SELECT sum(dl.qty_planned * coalesce(sl.rate, il.rate)) FROM delivery_lines dl
  LEFT JOIN so_lines sl ON sl.id = dl.so_line_id LEFT JOIN invoice_lines il ON il.id = dl.invoice_line_id WHERE dl.delivery_id = d.id), 0)`;

/** Open stops plus everything finished today, joined with the delivery men's names. */
export async function board(distributorId: number) {
  const [men, rows] = await Promise.all([
    deliveryMen(distributorId),
    q(sql`SELECT d.id, d.kind, d.status, d.assigned_to, d.assigned_at, d.started_at, d.completed_at, d.collected, d.pay_method, d.note, d.invoice_id,
        so.id AS so_id, so.no AS so_no, c.name AS customer, c.address, w.name AS wh, inv.no AS invoice_no, inv.total AS invoice_total,
        ${toReceiveSql(sql`d.invoice_id`)} AS to_receive,
        ${plannedSql} AS planned
      FROM deliveries d LEFT JOIN sales_orders so ON so.id = d.so_id JOIN customers c ON c.id = d.customer_id JOIN warehouses w ON w.id = d.warehouse_id
        LEFT JOIN sales_invoices inv ON inv.id = d.invoice_id
      WHERE d.status IN ('assigned', 'out') OR (d.status <> 'cancelled' AND d.completed_at >= current_date)
      ORDER BY d.assigned_to, d.id`),
  ]);
  const doneIds = rows.filter((r) => r.status !== "assigned" && r.status !== "out").map((r) => Number(r.id));
  const lineRows = doneIds.length
    ? await q(sql`SELECT dl.delivery_id, it.name, dl.qty_planned, dl.qty_delivered, dl.reason, coalesce(sl.rate, il.rate) AS rate
        FROM delivery_lines dl JOIN items it ON it.id = dl.item_id
        LEFT JOIN so_lines sl ON sl.id = dl.so_line_id LEFT JOIN invoice_lines il ON il.id = dl.invoice_line_id
        WHERE dl.delivery_id IN (${sql.join(doneIds.map((x) => sql`${x}`), sql`, `)}) ORDER BY dl.id`)
    : [];
  const nameOf = new Map(men.map((x) => [x.id, x.name]));
  // A login that was disabled after getting stops still shows up, by name.
  const missing = [...new Set(rows.map((r) => Number(r.assigned_to)))].filter((id) => !nameOf.has(id));
  if (missing.length) {
    const more = await authDb.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.distributorId, distributorId), inArray(users.id, missing)));
    for (const u of more) nameOf.set(u.id, u.name);
  }
  const list: BoardRow[] = rows.map((r) => ({
    id: Number(r.id),
    kind: r.kind === "invoice" ? "invoice" : "order",
    status: String(r.status) as DeliveryStatus,
    manId: Number(r.assigned_to),
    man: nameOf.get(Number(r.assigned_to)) ?? "Former delivery man",
    soId: r.so_id === null ? null : Number(r.so_id),
    soNo: (r.so_no as string | null) ?? null,
    customer: String(r.customer),
    address: (r.address as string | null) ?? null,
    warehouse: String(r.wh),
    invoiceId: r.invoice_id === null ? null : Number(r.invoice_id),
    invoiceNo: (r.invoice_no as string | null) ?? null,
    planned: n(r.planned),
    billed: r.invoice_total === null ? 0 : n(r.invoice_total),
    returned: lineRows.filter((l) => Number(l.delivery_id) === Number(r.id)).reduce((t, l) => t + Math.max(Number(l.qty_planned) - Number(l.qty_delivered), 0) * n(l.rate), 0),
    lines: lineRows
      .filter((l) => Number(l.delivery_id) === Number(r.id))
      .map((l) => ({ item: String(l.name), planned: Number(l.qty_planned), delivered: Number(l.qty_delivered), reason: (l.reason as string | null) ?? null })),
    collected: n(r.collected),
    toReceive: n(r.to_receive),
    payMethod: (r.pay_method as string | null) ?? null,
    note: (r.note as string | null) ?? null,
    assignedAt: iso(r.assigned_at)!,
    startedAt: iso(r.started_at),
    completedAt: iso(r.completed_at),
  }));

  const ids = new Set<number>([...men.map((x) => x.id), ...list.map((r) => r.manId)]);
  const menRows: ManRow[] = [...ids].map((id) => {
    const mine = list.filter((r) => r.manId === id);
    const open = mine.filter((r) => r.status === "assigned" || r.status === "out");
    const out = mine.filter((r) => r.status === "out").length;
    const finished = mine.filter((r) => !(r.status === "assigned" || r.status === "out"));
    const state: ManState = out > 0 ? "on_route" : open.length > 0 ? "waiting" : finished.length > 0 ? "done" : "idle";
    const stamps = mine.map((r) => r.completedAt ?? r.startedAt ?? r.assignedAt).sort();
    return {
      id,
      name: nameOf.get(id) ?? "Former delivery man",
      state,
      toGo: open.length,
      out,
      done: finished.length,
      collected: finished.reduce((s, r) => s + r.collected, 0),
      lastAt: stamps.length ? stamps[stamps.length - 1] : null,
    };
  });
  const order: Record<ManState, number> = { on_route: 0, waiting: 1, done: 2, idle: 3 };
  menRows.sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name));
  return { men: menRows, rows: list };
}

/** Everything the admin's live page shows, in one go (also what the polling endpoint returns). */
export async function adminDeliveryData(actor: Pick<SessionUser, "distributorId">) {
  const [b, invoices, men, whs] = await Promise.all([
    board(actor.distributorId),
    readyInvoices(),
    deliveryMen(actor.distributorId),
    q<{ id: number; name: string; kind: string }>(sql`SELECT id, name, kind FROM warehouses WHERE active ORDER BY kind, name`),
  ]);
  return {
    at: new Date().toISOString(),
    ...b,
    /** Invoices made, goods not delivered yet. */
    readyInvoices: invoices,
    deliveryMen: men,
    warehouses: whs.map((w) => ({ id: Number(w.id), name: String(w.name), kind: String(w.kind) })),
  };
}
export type AdminDeliveryData = Awaited<ReturnType<typeof adminDeliveryData>>;

const ids = (max: number) => z.array(z.coerce.number().int().positive()).max(max, "Too many at once").default([]);
const assignInput = z
  .object({
    soIds: ids(50),
    invoiceIds: ids(50),
    userId: z.coerce.number().int().positive("Choose a delivery man"),
    warehouseId: z.coerce.number().int().positive().optional().nullable(),
  })
  .refine((v) => v.soIds.length + v.invoiceIds.length > 0, { message: "Choose at least one order or invoice", path: ["soIds"] });

/**
 * Give orders and/or invoices to a delivery man. All or nothing. `warehouseId` overrides the document's own
 * warehouse (stock leaves it for an order, goods that come back go into it for an invoice).
 */
export async function assignDeliveries(actor: SessionUser, input: unknown) {
  const v = assignInput.parse(input);
  const [man] = await authDb
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.id, v.userId), eq(users.distributorId, actor.distributorId), sql`'delivery' = ANY(${users.roles})`, eq(users.status, "active")));
  if (!man) throw new DomainError("Choose a delivery man");
  const soIds = [...new Set(v.soIds)].sort((a, b) => a - b);
  const invIds = [...new Set(v.invoiceIds)].sort((a, b) => a - b);

  const made = await db.transaction(async (tx) => {
    if (v.warehouseId) {
      const [w] = await tx.select({ id: warehouses.id }).from(warehouses).where(and(eq(warehouses.id, v.warehouseId), eq(warehouses.active, true)));
      assert(w, "That warehouse is not available");
    }
    const out: { id: number; ref: string; customer: string; amount: number }[] = [];
    const nameOfCustomer = async (id: number) => (await tx.select({ name: customers.name }).from(customers).where(eq(customers.id, id)))[0]?.name ?? "";

    for (const soId of soIds) {
      const [so] = await tx.select().from(salesOrders).where(eq(salesOrders.id, soId)).for("update");
      if (!so) throw new DomainError(`Order #${soId} not found`);
      assert(so.status === "submitted" && !so.closed, `${so.no} is not open for delivery`);
      const lines = (await tx.select().from(soLines).where(eq(soLines.soId, soId))).filter((l) => l.qty > l.invoicedQty);
      assert(lines.length > 0, `${so.no} has nothing left to deliver`);
      const [busy] = await tx.select({ id: deliveries.id }).from(deliveries).where(and(eq(deliveries.soId, soId), inArray(deliveries.status, ["assigned", "out"])));
      assert(!busy, `${so.no} is already with a delivery man`);
      const [d] = await tx
        .insert(deliveries)
        .values({ kind: "order", soId, customerId: so.customerId, warehouseId: v.warehouseId ?? so.warehouseId, assignedTo: man.id, assignedBy: actor.id })
        .returning();
      await tx.insert(deliveryLines).values(lines.map((l) => ({ deliveryId: d.id, soLineId: l.id, itemId: l.itemId, qtyPlanned: l.qty - l.invoicedQty })));
      out.push({ id: d.id, ref: so.no, customer: await nameOfCustomer(so.customerId), amount: lines.reduce((s, l) => s + (l.qty - l.invoicedQty) * toNum(l.rate), 0) });
    }

    for (const invId of invIds) {
      const [inv] = await tx.select().from(salesInvoices).where(eq(salesInvoices.id, invId)).for("update");
      if (!inv) throw new DomainError(`Invoice #${invId} not found`);
      assert(inv.status === "submitted", `${inv.no} is ${inv.status}`);
      assert(!inv.deliveredAt, `${inv.no} is already delivered`);
      const lines = (await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invId))).filter((l) => l.qty > l.returnedQty);
      assert(lines.length > 0, `${inv.no} has nothing left to deliver`);
      const [busy] = await tx.select({ id: deliveries.id }).from(deliveries).where(and(eq(deliveries.invoiceId, invId), inArray(deliveries.status, ["assigned", "out"])));
      assert(!busy, `${inv.no} is already with a delivery man`);
      const [d] = await tx
        .insert(deliveries)
        .values({ kind: "invoice", soId: inv.soId, invoiceId: invId, customerId: inv.customerId, warehouseId: v.warehouseId ?? inv.warehouseId, assignedTo: man.id, assignedBy: actor.id })
        .returning();
      await tx.insert(deliveryLines).values(lines.map((l) => ({ deliveryId: d.id, invoiceLineId: l.id, itemId: l.itemId, qtyPlanned: l.qty - l.returnedQty })));
      out.push({ id: d.id, ref: inv.no, customer: await nameOfCustomer(inv.customerId), amount: lines.reduce((s, l) => s + (l.qty - l.returnedQty) * toNum(l.rate), 0) });
    }
    return out;
  });

  // Tell the delivery man (his phone), and keep the admin's own log.
  const shops = made.map((x) => x.customer);
  await notifyUser(man.id, {
    title: made.length === 1 ? `New delivery: ${made[0].customer}` : `${made.length} new deliveries`,
    body: made.length === 1 ? `${made[0].ref} · ${rs(round2(made[0].amount))}` : shops.slice(0, 4).join(", ") + (shops.length > 4 ? ` +${shops.length - 4} more` : ""),
    href: made.length === 1 ? `/delivery/${made[0].id}` : "/delivery",
  });
  for (const x of made) {
    await logActivity({ action: "assigned", entityKind: "delivery", entityId: x.id, ref: x.ref, party: x.customer, amount: round2(x.amount), note: `to ${man.name}` });
  }
  return { man, made };
}

/** Take a stop back from the delivery man (only while he has not finished it). */
export async function unassignDelivery(id: number) {
  const [d] = await qa<{ assigned_to: number; customer: string; ref: string }>(sql`SELECT d.assigned_to, c.name AS customer, coalesce(inv.no, so.no) AS ref
    FROM deliveries d JOIN customers c ON c.id = d.customer_id LEFT JOIN sales_invoices inv ON inv.id = d.invoice_id LEFT JOIN sales_orders so ON so.id = d.so_id
    WHERE d.id = ${id}`);
  const res = await qa(sql`UPDATE deliveries SET status = 'cancelled', completed_at = now()
    WHERE id = ${id} AND status IN ('assigned', 'out') AND finishing_at IS NULL RETURNING id`);
  if (!d || !res.length) throw new DomainError("This stop can no longer be taken back");
  await notifyUser(Number(d.assigned_to), { title: `Delivery removed: ${d.customer}`, body: `${d.ref} was taken back by the office. You do not need to deliver it.`, href: "/delivery" });
  await logActivity({ action: "updated", entityKind: "delivery", entityId: id, ref: d.ref, party: d.customer, note: "Delivery taken back from the delivery man" });
}

/** Invoices handed over without a delivery man (counter sales, pick-ups): mark them delivered by hand. */
export async function markInvoiceDelivered(invoiceId: number) {
  const res = await qa(sql`UPDATE sales_invoices i SET delivered_at = now()
    WHERE i.id = ${invoiceId} AND i.status = 'submitted' AND i.delivered_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.invoice_id = i.id AND d.status IN ('assigned', 'out')) RETURNING i.id`);
  if (!res.length) throw new DomainError("This invoice can't be marked as delivered (already delivered, or with a delivery man)");
  await logDoc("delivered", "sales_invoice", invoiceId, undefined, "Marked as delivered by the office");
}

// ───────────────────────── delivery man: his stops ─────────────────────────

export function assertDriver(user: Pick<SessionUser, "role">) {
  if (user.role !== "delivery") throw new DomainError("This is only for delivery men");
}

export type Stop = {
  id: number;
  kind: "order" | "invoice";
  status: DeliveryStatus;
  soNo: string | null;
  customer: string;
  address: string | null;
  phone: string | null;
  territory: string | null;
  items: number;
  pieces: number;
  amount: number;
  collected: number;
  invoiceNo: string | null;
  completedAt: string | null;
};

const stopCols = sql`d.id, d.kind, d.status, d.collected, d.completed_at, so.no AS so_no, c.name AS customer, c.address, c.phone, t.name AS territory, inv.no AS invoice_no,
  (SELECT count(*)::int FROM delivery_lines WHERE delivery_id = d.id) AS items,
  (SELECT coalesce(sum(qty_planned), 0)::int FROM delivery_lines WHERE delivery_id = d.id) AS pieces,
  ${plannedSql} AS amount`;
const stopFrom = sql`FROM deliveries d LEFT JOIN sales_orders so ON so.id = d.so_id JOIN customers c ON c.id = d.customer_id
  LEFT JOIN territories t ON t.id = c.territory_id LEFT JOIN sales_invoices inv ON inv.id = d.invoice_id`;

const toStop = (r: Row): Stop => ({
  id: Number(r.id),
  kind: r.kind === "invoice" ? "invoice" : "order",
  status: String(r.status) as DeliveryStatus,
  soNo: (r.so_no as string | null) ?? null,
  customer: String(r.customer),
  address: (r.address as string | null) ?? null,
  phone: (r.phone as string | null) ?? null,
  territory: (r.territory as string | null) ?? null,
  items: Number(r.items),
  pieces: Number(r.pieces),
  amount: n(r.amount),
  collected: n(r.collected),
  invoiceNo: (r.invoice_no as string | null) ?? null,
  completedAt: iso(r.completed_at),
});

/** The delivery man's open stops and what he finished today. */
export async function myStops(userId: number) {
  const rows = await q(sql`SELECT ${stopCols} ${stopFrom}
    WHERE d.assigned_to = ${userId} AND (d.status IN ('assigned', 'out') OR (d.status <> 'cancelled' AND d.completed_at >= current_date))
    ORDER BY d.id`);
  const all = rows.map(toStop);
  const open = all.filter((s) => s.status === "assigned" || s.status === "out");
  const done = all.filter((s) => !(s.status === "assigned" || s.status === "out"));
  return {
    open,
    done,
    started: open.some((s) => s.status === "out"),
    collectedToday: done.reduce((s, x) => s + x.collected, 0),
    toCollect: open.reduce((s, x) => s + x.amount, 0),
  };
}

export type StopLine = { id: number; item: string; code: string; ppc: number; planned: number; delivered: number; rate: number; reason: string | null };

/** One of his stops, or null (also null for anyone else's stop). */
export async function myStop(userId: number, id: number) {
  const [head] = await q(sql`SELECT ${stopCols}, d.note, d.pay_method, so.remarks, so.id AS so_id, c.owner_name, w.name AS wh,
      CASE WHEN d.invoice_id IS NULL THEN NULL ELSE (SELECT coalesce(sum(amount), 0) FROM party_ledger WHERE against_type = 'sales_invoice' AND against_id = d.invoice_id) END AS balance
    ${stopFrom} JOIN warehouses w ON w.id = d.warehouse_id WHERE d.id = ${id} AND d.assigned_to = ${userId}`);
  if (!head) return null;
  const lines = await q(sql`SELECT dl.id, dl.qty_planned, dl.qty_delivered, dl.reason, coalesce(sl.rate, il.rate) AS rate, it.name, it.code, it.pcs_per_carton
    FROM delivery_lines dl LEFT JOIN so_lines sl ON sl.id = dl.so_line_id LEFT JOIN invoice_lines il ON il.id = dl.invoice_line_id
      JOIN items it ON it.id = dl.item_id WHERE dl.delivery_id = ${id} ORDER BY dl.id`);
  return {
    ...toStop(head),
    note: (head.note as string | null) ?? null,
    payMethod: (head.pay_method as string | null) ?? null,
    remarks: (head.remarks as string | null) ?? null,
    owner: (head.owner_name as string | null) ?? null,
    warehouse: String(head.wh),
    /** Invoice stops: what the shop still owes on the invoice right now (before anything he reports). */
    balance: head.balance === null ? null : n(head.balance),
    lines: lines.map(
      (l): StopLine => ({
        id: Number(l.id),
        item: String(l.name),
        code: String(l.code),
        ppc: Number(l.pcs_per_carton),
        planned: Number(l.qty_planned),
        delivered: Number(l.qty_delivered),
        rate: n(l.rate),
        reason: (l.reason as string | null) ?? null,
      }),
    ),
  };
}

/** He leaves with his stops: every assigned stop becomes "out for delivery", and the admin sees him on the road. */
/** Marks his assigned stops as out for delivery: one stop (`stopId`), or all of them. */
export async function startRoute(user: SessionUser, stopId?: number) {
  assertDriver(user);
  const res = await qa<{ id: number; customer: string }>(sql`WITH up AS (
      UPDATE deliveries SET status = 'out', started_at = now() WHERE assigned_to = ${user.id} AND status = 'assigned' AND (${stopId ?? null}::int IS NULL OR id = ${stopId ?? null}::int) RETURNING id, customer_id)
    SELECT up.id, c.name AS customer FROM up JOIN customers c ON c.id = up.customer_id ORDER BY up.id`);
  if (res.length) {
    const shops = res.map((r) => String(r.customer));
    await logActivity({
      action: "started",
      entityKind: "delivery",
      entityId: Number(res[0].id),
      ref: `run of ${res.length} stop${res.length === 1 ? "" : "s"}`,
      note: shops.slice(0, 4).join(", ") + (shops.length > 4 ? ` +${shops.length - 4} more` : ""),
    });
  }
  return res.length;
}

const completeInput = z.object({
  lines: z
    .array(
      z.object({
        lineId: z.coerce.number().int().positive(),
        qty: z.coerce.number().int("Qty must be whole pieces").min(0, "Qty can't be negative"),
        reason: z.string().optional().nullable(),
      }),
    )
    .min(1),
  /** Money taken at the shop. */
  paid: z.coerce.number().min(0, "Amount can't be negative").default(0),
  method: z.enum(["cash", "bank", "cheque"]).default("cash"),
  reference: z.string().trim().max(120).optional().nullable(),
  note: z.string().trim().max(500).optional().nullable(),
});

/** Header reason of a sales return, from the delivery man's reasons. */
const RETURN_REASON = { refused: "unsold", damaged: "damaged", closed: "unsold", wrong: "wrong_item", other: "other" } as const;

/**
 * He reports the stop: what reached the shop and what money he took. See the top of this file for what that
 * creates. If any step fails, what was already created is undone and the stop stays open to try again.
 */
export async function completeDelivery(user: SessionUser, deliveryId: number, input: unknown) {
  assertDriver(user);
  const v = completeInput.parse(input);

  // Claim the stop, so a double tap (or two phones) cannot make two invoices / receipts.
  const [d] = await qa<{ id: number; kind: string; so_id: number | null; invoice_id: number | null; customer_id: number; warehouse_id: number }>(sql`UPDATE deliveries SET finishing_at = now()
    WHERE id = ${deliveryId} AND assigned_to = ${user.id} AND status IN ('assigned', 'out')
      AND (finishing_at IS NULL OR finishing_at < now() - interval '2 minutes')
    RETURNING id, kind, so_id, invoice_id, customer_id, warehouse_id`);
  if (!d) {
    const [x] = await qa<{ status: string }>(sql`SELECT status FROM deliveries WHERE id = ${deliveryId} AND assigned_to = ${user.id}`);
    if (!x) throw new DomainError("Delivery not found");
    if (x.status !== "assigned" && x.status !== "out") throw new DomainError("This stop is already finished");
    throw new DomainError("This stop is being saved. Wait a moment and check the list.");
  }

  try {
    const lines = await qa<{ id: number; so_line_id: number | null; invoice_line_id: number | null; item_id: number; qty_planned: number; rate: string; name: string }>(sql`SELECT dl.id, dl.so_line_id, dl.invoice_line_id, dl.item_id, dl.qty_planned,
        coalesce(sl.rate, il.rate) AS rate, it.name
      FROM delivery_lines dl LEFT JOIN so_lines sl ON sl.id = dl.so_line_id LEFT JOIN invoice_lines il ON il.id = dl.invoice_line_id
        JOIN items it ON it.id = dl.item_id WHERE dl.delivery_id = ${deliveryId} ORDER BY dl.id`);
    const said = new Map(v.lines.map((l) => [l.lineId, l]));
    const outcome = lines.map((l) => {
      const s = said.get(l.id);
      if (!s) throw new DomainError("Enter the delivered qty for every item");
      if (s.qty > l.qty_planned) throw new DomainError(`${l.name}: you can't deliver more than ${l.qty_planned} pcs`);
      const short = s.qty < l.qty_planned;
      const reason = s.reason && isShortReason(s.reason) ? s.reason : null;
      if (short && !reason) throw new DomainError(`Say why ${l.name} was not fully delivered`);
      return { line: l, qty: s.qty, reason: short ? reason : null };
    });
    const delivered = outcome.filter((o) => o.qty > 0);
    const [ctx] = await qa<{ customer: string; so_id: number | null; so_no: string | null; salesperson_id: number | null; inv_no: string | null }>(sql`SELECT c.name AS customer, so.id AS so_id, so.no AS so_no,
        coalesce(inv.salesperson_id, so.salesperson_id) AS salesperson_id, inv.no AS inv_no
      FROM deliveries d JOIN customers c ON c.id = d.customer_id LEFT JOIN sales_orders so ON so.id = d.so_id LEFT JOIN sales_invoices inv ON inv.id = d.invoice_id WHERE d.id = ${deliveryId}`);
    const why = [...new Set(outcome.filter((o) => o.reason).map((o) => SHORT_REASONS[o.reason as keyof typeof SHORT_REASONS]))].join(", ");
    const note = [why && `Not delivered: ${why}`, v.note].filter(Boolean).join(". ") || null;
    const full = outcome.every((o) => o.qty === o.line.qty_planned);
    const status: DeliveryStatus = !delivered.length ? "failed" : full ? "delivered" : "partial";

    let invoice: { id: number; no: string } | null = null;
    let paid = 0;
    let returned = 0;

    if (!delivered.length) {
      assert(v.paid === 0, "Nothing was delivered, so no money can be taken");
      assert(note, "Say why nothing was delivered");
      if (d.kind === "invoice" && d.invoice_id) invoice = { id: d.invoice_id, no: String(ctx.inv_no) };
    } else if (d.kind === "order") {
      const inv = await createSalesInvoice({
        customerId: d.customer_id,
        soId: d.so_id,
        salespersonId: ctx.salesperson_id,
        warehouseId: d.warehouse_id,
        date: today(),
        remarks: `Delivered by ${user.name}`,
        paidNow: v.paid,
        paidMethod: v.method,
        paidReference: v.reference || null,
        lines: delivered.map((o) => ({ soLineId: o.line.so_line_id, itemId: o.line.item_id, qty: o.qty, rate: n(o.line.rate) })),
      });
      try {
        await submitSalesInvoice(inv.id);
      } catch (e) {
        await deleteDraft("sales_invoice", inv.id).catch(() => undefined);
        throw e;
      }
      invoice = { id: inv.id, no: inv.no };
      paid = round2(v.paid);
      await qa(sql`UPDATE sales_invoices SET delivered_at = now() WHERE id = ${inv.id}`);
    } else {
      // Invoice stop: stock already left. What came back is a sales return; money taken is a receipt against the invoice.
      assert(d.invoice_id, "This stop has no invoice");
      invoice = { id: d.invoice_id, no: String(ctx.inv_no) };
      const shortLines = outcome.filter((o) => o.qty < o.line.qty_planned);
      let ret: { id: number } | null = null;
      if (shortLines.length) {
        const reasons = [...new Set(shortLines.map((o) => o.reason as keyof typeof RETURN_REASON))];
        ret = await createSalesReturn({
          invoiceId: d.invoice_id,
          warehouseId: d.warehouse_id,
          reason: reasons.length === 1 ? RETURN_REASON[reasons[0]] : "other",
          remarks: `Not delivered · reported by ${user.name}`,
          lines: shortLines.map((o) => ({ invoiceLineId: o.line.invoice_line_id, qty: o.line.qty_planned - o.qty, condition: o.reason === "damaged" ? "damaged" : "good" })),
        });
        try {
          await submitSalesReturn(ret.id);
        } catch (e) {
          await deleteDraft("sales_return", ret.id).catch(() => undefined);
          throw e;
        }
        returned = round2(shortLines.reduce((s, o) => s + (o.line.qty_planned - o.qty) * n(o.line.rate), 0));
      }
      if (v.paid > 0) {
        // The money is only noted here ("collected by the delivery man"). The invoice stays unpaid until the admin books the receipt.
        try {
          const open = round2(await invoiceOutstanding(d.invoice_id));
          if (round2(v.paid) > open) throw new DomainError(`That is more than the shop owes on ${invoice.no} (${rs(open)}${returned ? " after the returned goods" : ""})`);
          paid = round2(v.paid);
        } catch (e) {
          if (ret) await cancelSalesReturn(ret.id).catch(() => undefined); // undo the return too: all or nothing
          throw e;
        }
      }
      await qa(sql`UPDATE sales_invoices SET delivered_at = now() WHERE id = ${d.invoice_id}`);
    }

    await db.transaction(async (tx) => {
      for (const o of outcome) {
        await tx.update(deliveryLines).set({ qtyDelivered: o.qty, reason: o.reason }).where(eq(deliveryLines.id, o.line.id));
      }
      await tx
        .update(deliveries)
        .set({
          status,
          invoiceId: invoice?.id ?? null,
          collected: m(paid),
          payMethod: paid > 0 ? v.method : null,
          payReference: paid > 0 ? v.reference || null : null,
          note,
          completedAt: sql`now()`, // the database clock, to compare with receipt times
          finishingAt: null,
          startedAt: sql`coalesce(${deliveries.startedAt}, now())`,
        })
        .where(eq(deliveries.id, deliveryId));
    });

    // The admin's bell: who delivered what, and the money.
    if (delivered.length && invoice) {
      const bits = [
        status === "partial" ? "Partly delivered" : "Delivered in full",
        paid > 0 ? `collected ${rs(paid)}` : "nothing collected",
        returned > 0 ? `returned ${rs(returned)}` : null,
        why && `not delivered: ${why}`,
        `at ${ctx.customer}`,
      ];
      await logDoc("delivered", "sales_invoice", invoice.id, undefined, bits.filter(Boolean).join(" · "));
    } else if (invoice) {
      await logDoc("failed", "sales_invoice", invoice.id, undefined, `${note} · at ${ctx.customer}`);
    } else if (ctx.so_id) {
      await logActivity({ action: "failed", entityKind: "sales_order", entityId: ctx.so_id, ref: ctx.so_no, party: ctx.customer, note });
    }
    return { status, invoiceNo: invoice?.no ?? null, collected: paid, returned };
  } catch (e) {
    await qa(sql`UPDATE deliveries SET finishing_at = NULL WHERE id = ${deliveryId}`).catch(() => undefined);
    throw e;
  }
}
