import "server-only";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import { authDb } from "@/db";
import { distributors, sessions, users, type UserRole } from "@/db/schema";
import { hashToken, newToken } from "./tokens";

export const SESSION_COOKIE = "dms_session";
export const SESSION_DAYS = 14;

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  distributorId: number;
  distributorName: string;
  /** Row of the salespersons master this login is tied to (salesperson role). */
  salespersonId: number | null;
  sessionId: number;
};

/** Create a session row for the user and return the raw cookie token (never stored). */
export async function createSession(userId: number, userAgent?: string | null): Promise<{ token: string; expiresAt: Date }> {
  const { token, hash } = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await authDb.insert(sessions).values({ userId, tokenHash: hash, expiresAt, userAgent: userAgent?.slice(0, 300) ?? null });
  // Opportunistic cleanup of this user's dead sessions.
  await authDb.delete(sessions).where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, new Date())));
  return { token, expiresAt };
}

/** The user behind a cookie token, or null if it is unknown/expired/disabled. */
export async function findSessionUser(token: string): Promise<SessionUser | null> {
  if (!token || token.length > 200) return null;
  const [row] = await authDb
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      distributorId: users.distributorId,
      distributorName: distributors.name,
      salespersonId: users.salespersonId,
      sessionId: sessions.id,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(distributors, eq(distributors.id, users.distributorId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date()), eq(users.status, "active"), eq(distributors.active, true)));
  return row ?? null;
}

export async function destroySession(token: string) {
  await authDb.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/** Sign a user out everywhere (password change, deactivation). `exceptSessionId` keeps the current one. */
export async function destroyUserSessions(userId: number, exceptSessionId?: number) {
  await authDb
    .delete(sessions)
    .where(exceptSessionId ? and(eq(sessions.userId, userId), ne(sessions.id, exceptSessionId)) : eq(sessions.userId, userId));
}
