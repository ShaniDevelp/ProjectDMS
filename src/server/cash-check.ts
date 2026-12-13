import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { authDb, db } from "@/db";
import { activityLog, users } from "@/db/schema";
import { toReceiveSql } from "./collector";
import { localDay, today, toNum } from "./util";

/**
 * Delivery-man cash check: money a delivery man took at shops versus what the office has booked as received.
 * "Still with him" = collected − received. After GRACE_HOURS it counts as late, and the admin gets an alert.
 * Nothing here changes any money or invoice; it only reads and warns.
 */

type Row = Record<string, unknown>;
const n = (v: unknown) => toNum(v as string);
const iso = (v: unknown) => (v ? new Date(v as string | Date).toISOString() : null);

/** Cash should reach the office within this many hours of the delivery. */
export const GRACE_HOURS = 12;

export type CashStop = {
  deliveryId: number;
  manId: number;
  man: string;
  invoiceId: number;
  invoiceNo: string;
  customerId: number;
  customer: string;
  collected: number;
  /** Not yet booked as received by the office. */
  pending: number;
  payMethod: string | null;
  completedAt: string;
  hours: number;
  late: boolean;
};

export type CashMan = {
  id: number;
  name: string;
  /** Collected on deliveries finished inside the chosen days. */
  collected: number;
  /** Of that, already booked at the office. */
  received: number;
  /** Everything still with him, any day. */
  pending: number;
  late: number;
  lateAmount: number;
  oldestHours: number | null;
  stops: CashStop[];
};

export type CashRange = "today" | "yesterday" | "7d" | "30d";
export const RANGES: { key: CashRange; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
];

function rangeDates(range: CashRange): { from: string; to: string } {
  const t = today();
  const back = (days: number) => {
    const d = new Date(`${t}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - days);
    return d.toISOString().slice(0, 10);
  };
  if (range === "yesterday") return { from: back(1), to: back(1) };
  if (range === "7d") return { from: back(6), to: t };
  if (range === "30d") return { from: back(29), to: t };
  return { from: t, to: t };
}

/**
 * One row per invoice a delivery man took money for (latest delivery of that invoice), with how much is still
 * not received. Using the invoice keeps a re-delivered invoice from being counted twice.
 */
async function cashRows(): Promise<Row[]> {
  return (
    await db.execute(sql`
    SELECT DISTINCT ON (d.invoice_id) d.id, d.assigned_to, d.invoice_id, d.pay_method, d.completed_at,
      i.no AS invoice_no, c.id AS customer_id, c.name AS customer,
      (SELECT coalesce(sum(x.collected), 0) FROM deliveries x WHERE x.invoice_id = d.invoice_id AND x.status IN ('delivered', 'partial')) AS collected,
      ${toReceiveSql(sql`d.invoice_id`)} AS pending,
      extract(epoch FROM (now() - d.completed_at)) / 3600 AS hours
    FROM deliveries d
      JOIN sales_invoices i ON i.id = d.invoice_id
      JOIN customers c ON c.id = d.customer_id
    WHERE d.status IN ('delivered', 'partial') AND d.collected > 0 AND d.invoice_id IS NOT NULL AND d.completed_at IS NOT NULL
      AND i.status = 'submitted'
    ORDER BY d.invoice_id, d.completed_at DESC`)
  ).rows as Row[];
}

async function namesFor(distributorId: number, ids: number[]) {
  if (!ids.length) return new Map<number, string>();
  const rows = await authDb
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(eq(users.distributorId, distributorId), inArray(users.id, ids)));
  return new Map(rows.map((u) => [u.id, u.name]));
}

/** The cash check page: per delivery man, for the chosen days, plus everything still not handed in. */
export async function cashCheck(distributorId: number, range: CashRange | { from: string; to: string } = "today") {
  const { from, to } = typeof range === "string" ? rangeDates(range) : range;
  const rows = await cashRows();
  const names = await namesFor(distributorId, [...new Set(rows.map((r) => Number(r.assigned_to)))]);

  const men = new Map<number, CashMan>();
  const man = (id: number) => {
    if (!men.has(id)) men.set(id, { id, name: names.get(id) ?? "Former delivery man", collected: 0, received: 0, pending: 0, late: 0, lateAmount: 0, oldestHours: null, stops: [] });
    return men.get(id)!;
  };

  for (const r of rows) {
    const id = Number(r.assigned_to);
    const collected = n(r.collected);
    const pending = n(r.pending);
    const hours = Math.max(0, n(r.hours));
    // Day in server local time, so it matches today() even when the database clock is UTC.
    const day = localDay(new Date(r.completed_at as string | Date));
    const inRange = (!from || day >= from) && (!to || day <= to);
    if (!inRange && pending <= 0) continue;
    const m = man(id);
    if (inRange) {
      m.collected += collected;
      m.received += Math.max(0, collected - pending);
    }
    if (pending > 0) {
      const late = hours >= GRACE_HOURS;
      m.pending += pending;
      if (late) {
        m.late++;
        m.lateAmount += pending;
      }
      m.oldestHours = Math.max(m.oldestHours ?? 0, hours);
      m.stops.push({
        deliveryId: Number(r.id),
        manId: id,
        man: m.name,
        invoiceId: Number(r.invoice_id),
        invoiceNo: String(r.invoice_no),
        customerId: Number(r.customer_id),
        customer: String(r.customer),
        collected,
        pending,
        payMethod: (r.pay_method as string | null) ?? null,
        completedAt: iso(r.completed_at)!,
        hours,
        late,
      });
    }
  }

  const list = [...men.values()];
  for (const m of list) m.stops.sort((a, b) => b.hours - a.hours);
  list.sort((a, b) => b.lateAmount - a.lateAmount || b.pending - a.pending || a.name.localeCompare(b.name));
  return {
    range,
    from,
    to,
    graceHours: GRACE_HOURS,
    men: list,
    totals: {
      collected: list.reduce((s, m) => s + m.collected, 0),
      received: list.reduce((s, m) => s + m.received, 0),
      pending: list.reduce((s, m) => s + m.pending, 0),
      late: list.reduce((s, m) => s + m.late, 0),
      lateAmount: list.reduce((s, m) => s + m.lateAmount, 0),
    },
  };
}

/** Dashboard numbers: cash still with delivery men, and how much of it is late. */
export async function cashSummary() {
  const rows = await cashRows();
  let pending = 0;
  let late = 0;
  let lateAmount = 0;
  for (const r of rows) {
    const p = n(r.pending);
    if (p <= 0) continue;
    pending += p;
    if (n(r.hours) >= GRACE_HOURS) {
      late++;
      lateAmount += p;
    }
  }
  return { pending, late, lateAmount };
}

/**
 * Adds one "cash not handed in" alert to the admin's notifications for every late delivery that does not have one
 * yet. Safe to call often (it runs when the admin's bell refreshes). Never throws.
 */
export async function raiseCashAlerts(distributorId: number): Promise<number> {
  try {
    const late = (await cashRows()).filter((r) => n(r.pending) > 0 && n(r.hours) >= GRACE_HOURS);
    if (!late.length) return 0;
    const ids = late.map((r) => Number(r.id));
    const done = (
      await db.execute(sql`SELECT entity_id FROM activity_log WHERE action = 'cash_pending' AND entity_kind = 'delivery'
        AND entity_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`)
    ).rows.map((r) => Number(r.entity_id));
    const fresh = late.filter((r) => !done.includes(Number(r.id)));
    if (!fresh.length) return 0;
    const names = await namesFor(distributorId, [...new Set(fresh.map((r) => Number(r.assigned_to)))]);
    await db.insert(activityLog).values(
      fresh.map((r) => ({
        actor: names.get(Number(r.assigned_to)) ?? "Delivery man",
        action: "cash_pending",
        entityKind: "delivery",
        entityId: Number(r.id),
        ref: String(r.invoice_no),
        party: String(r.customer),
        amount: n(r.pending).toFixed(2),
        note: `Not handed in after ${GRACE_HOURS} hours`,
      })),
    );
    return fresh.length;
  } catch (err) {
    console.error("cash alerts failed", err);
    return 0;
  }
}
