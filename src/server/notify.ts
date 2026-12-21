import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { userNotifications } from "@/db/schema";
import { pushToUser } from "./push";

export type MyNotification = { id: number; at: string; title: string; body: string | null; href: string | null; read: boolean };

/** A message for one login (delivery man, salesperson). Never throws: a notification must not fail the real action. */
export async function notifyUser(userId: number, n: { title: string; body?: string | null; href?: string | null }) {
  try {
    await db.insert(userNotifications).values({ userId, title: n.title, body: n.body ?? null, href: n.href ?? null });
  } catch (err) {
    console.error("notification failed", err);
  }
  await pushToUser(userId, n);
}

/** The person's latest notifications and how many are unread. Only ever their own. */
export async function myNotifications(userId: number, limit = 15) {
  const [rows, cnt] = await Promise.all([
    db.execute(sql`SELECT id, at, title, body, href, read_at FROM user_notifications WHERE user_id = ${userId} ORDER BY at DESC, id DESC LIMIT ${limit}`),
    db.execute(sql`SELECT count(*)::int AS n FROM user_notifications WHERE user_id = ${userId} AND read_at IS NULL`),
  ]);
  const items: MyNotification[] = rows.rows.map((r) => ({
    id: Number(r.id),
    at: new Date(r.at as string | Date).toISOString(),
    title: String(r.title),
    body: (r.body as string | null) ?? null,
    href: (r.href as string | null) ?? null,
    read: r.read_at !== null,
  }));
  return { items, unread: Number(cnt.rows[0]?.n ?? 0) };
}

/** Mark some (or all, when `ids` is omitted) of the person's own notifications as read. */
export async function markMineRead(userId: number, ids?: number[]) {
  if (ids && !ids.length) return;
  const only = ids ? sql`AND id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})` : sql``;
  await db.execute(sql`UPDATE user_notifications SET read_at = now() WHERE user_id = ${userId} AND read_at IS NULL ${only}`);
}
