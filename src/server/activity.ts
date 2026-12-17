import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { activityLog } from "@/db/schema";
import { AREAS, isAction, type Activity, type ActivityAction, type Area } from "@/lib/activity-meta";
import { isDocKind, isMasterKind, type DocKind, type MasterKind } from "@/lib/docs-meta";
import { currentUser } from "./auth";
import { docBrief } from "./queries";
import { m } from "./util";

type Row = Record<string, unknown>;

/** Record one action. Never throws: a logging hiccup must not fail the user's save. */
export async function logActivity(e: {
  action: ActivityAction;
  entityKind: string;
  entityId?: number | null;
  ref?: string | null;
  party?: string | null;
  amount?: number | null;
  note?: string | null;
}) {
  try {
    const user = await currentUser();
    await db.insert(activityLog).values({
      actor: user?.name ?? "System",
      actorId: user?.id ?? null,
      action: e.action,
      entityKind: e.entityKind,
      entityId: e.entityId ?? null,
      ref: e.ref ?? null,
      party: e.party ?? null,
      amount: e.amount === null || e.amount === undefined ? null : m(e.amount),
      note: e.note ?? null,
    });
  } catch (err) {
    console.error("activity log failed", err);
  }
}

/** Doc no / party / total for a document, or null (never throws). */
export async function docInfo(kind: DocKind, id: number) {
  try {
    return await docBrief(kind, id);
  } catch {
    return null;
  }
}

/** Log a document action, looking up its no, party and total. Pass `info` when the doc is about to disappear. */
export async function logDoc(action: ActivityAction, kind: DocKind, id: number, info?: Awaited<ReturnType<typeof docInfo>>, note?: string) {
  const d = info === undefined ? await docInfo(kind, id) : info;
  await logActivity({ action, entityKind: kind, entityId: id, ref: d?.no ?? `#${id}`, party: d?.party, amount: d?.total, note });
}

/** Name of a master record, or null. */
export async function masterName(kind: MasterKind, id: number): Promise<string | null> {
  try {
    const r = await db.execute(sql`SELECT name FROM ${sql.identifier(kind)} WHERE id = ${id}`);
    return (r.rows[0]?.name as string | undefined) ?? null;
  } catch {
    return null;
  }
}

// ───────────────────────── reading ─────────────────────────

const toActivity = (r: Row): Activity => ({
  id: Number(r.id),
  at: new Date(r.at as string | Date).toISOString(),
  actor: String(r.actor),
  action: String(r.action),
  entityKind: String(r.entity_kind),
  entityId: r.entity_id === null ? null : Number(r.entity_id),
  ref: (r.ref as string | null) ?? null,
  party: (r.party as string | null) ?? null,
  amount: r.amount === null ? null : Number(r.amount),
  note: (r.note as string | null) ?? null,
  read: r.read_at !== null,
});

/** Bell: latest few + how many are unread. */
export async function latestActivity(limit = 5) {
  const [rows, cnt] = await Promise.all([
    db.execute(sql`SELECT * FROM activity_log ORDER BY at DESC, id DESC LIMIT ${limit}`),
    db.execute(sql`SELECT count(*)::int AS n FROM activity_log WHERE read_at IS NULL`),
  ]);
  return { items: rows.rows.map(toActivity), unread: Number(cnt.rows[0]?.n ?? 0) };
}

/** Live feed: what others did after entry `afterId` (oldest first, at most `limit`). */
export async function activityAfter(afterId: number, meId: number, limit = 10) {
  const r = await db.execute(
    sql`SELECT * FROM (SELECT * FROM activity_log WHERE id > ${afterId} AND actor_id IS DISTINCT FROM ${meId} ORDER BY id DESC LIMIT ${limit}) x ORDER BY id`,
  );
  return r.rows.map(toActivity);
}

export const SHOWS = {
  unread: { label: "Unread", where: sql`read_at IS NULL` },
  docs: { label: "Documents", where: sql`entity_kind IN (${sql.join(
    [...AREAS.selling.kinds, ...AREAS.buying.kinds, ...AREAS.stock.kinds].map((k) => sql`${k}`),
    sql`, `,
  )})` },
  setup: { label: "Setup changes", where: sql`entity_kind IN (${sql.join(AREAS.setup.kinds.map((k) => sql`${k}`), sql`, `)})` },
  risky: { label: "Cancelled / deleted", where: sql`action IN ('cancelled','deleted')` },
} as const;
export type Show = keyof typeof SHOWS;

export type ActivityFilter = {
  q?: string;
  area?: string;
  action?: string;
  actor?: string;
  from?: string;
  to?: string;
  show?: string;
  page?: number;
  pageSize?: number;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Everything except the `show` chip: chips count within these. */
function baseWhere(f: ActivityFilter): SQL[] {
  const w: SQL[] = [];
  const q = f.q?.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    w.push(sql`(ref ILIKE ${like} OR party ILIKE ${like} OR actor ILIKE ${like} OR note ILIKE ${like} OR replace(entity_kind, '_', ' ') ILIKE ${like})`);
  }
  if (f.area && f.area in AREAS) w.push(sql`entity_kind IN (${sql.join(AREAS[f.area as Area].kinds.map((k) => sql`${k}`), sql`, `)})`);
  else if (f.area && (isDocKind(f.area) || isMasterKind(f.area))) w.push(sql`entity_kind = ${f.area}`);
  if (f.action && isAction(f.action)) w.push(sql`action = ${f.action}`);
  if (f.actor) w.push(sql`actor = ${f.actor}`);
  // Day boundaries in the database's time zone.
  if (f.from && ISO.test(f.from)) w.push(sql`at >= ${f.from}::date`);
  if (f.to && ISO.test(f.to)) w.push(sql`at < ${f.to}::date + 1`);
  return w;
}

const whereSql = (w: SQL[]) => (w.length ? sql`WHERE ${sql.join(w, sql` AND `)}` : sql``);

export async function listActivity(f: ActivityFilter) {
  const base = baseWhere(f);
  const show = f.show && f.show in SHOWS ? (f.show as Show) : null;
  const all = show ? [...base, SHOWS[show].where] : base;
  const size = f.pageSize ?? 50;

  const countCols = sql.join(
    Object.entries(SHOWS).map(([k, s]) => sql`count(*) FILTER (WHERE ${s.where})::int AS ${sql.identifier(k)}`),
    sql`, `,
  );
  const [counts, totalRes, actors, stats] = await Promise.all([
    db.execute(sql`SELECT count(*)::int AS ${sql.identifier("all")}, ${countCols} FROM activity_log ${whereSql(base)}`),
    db.execute(sql`SELECT count(*)::int AS n FROM activity_log ${whereSql(all)}`),
    db.execute(sql`SELECT DISTINCT actor FROM activity_log ORDER BY actor`),
    db.execute(sql`SELECT
        count(*) FILTER (WHERE read_at IS NULL)::int AS unread,
        count(*) FILTER (WHERE at >= current_date)::int AS today,
        count(*) FILTER (WHERE at >= current_date - 6)::int AS week,
        count(*) FILTER (WHERE at >= current_date - 6 AND action IN ('cancelled','deleted'))::int AS risky_week
      FROM activity_log`),
  ]);
  const total = Number(totalRes.rows[0]?.n ?? 0);
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pages, Math.max(1, f.page ?? 1));
  const rows = await db.execute(sql`SELECT * FROM activity_log ${whereSql(all)} ORDER BY at DESC, id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`);

  const c = counts.rows[0] ?? {};
  const st = stats.rows[0] ?? {};
  return {
    rows: rows.rows.map(toActivity),
    total,
    page,
    pages,
    size,
    show,
    counts: Object.fromEntries(["all", ...Object.keys(SHOWS)].map((k) => [k, Number(c[k] ?? 0)])) as Record<"all" | Show, number>,
    actors: actors.rows.map((r) => String(r.actor)),
    stats: { unread: Number(st.unread ?? 0), today: Number(st.today ?? 0), week: Number(st.week ?? 0), riskyWeek: Number(st.risky_week ?? 0) },
  };
}

/** Mark some (or all, when `ids` is omitted) notifications as read. */
export async function markRead(ids?: number[]) {
  if (ids && !ids.length) return;
  const only = ids ? sql`AND id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})` : sql``;
  await db.execute(sql`UPDATE activity_log SET read_at = now() WHERE read_at IS NULL ${only}`);
}

export async function getActivity(id: number) {
  const r = await db.execute(sql`SELECT * FROM activity_log WHERE id = ${id}`);
  return r.rows[0] ? toActivity(r.rows[0]) : null;
}
