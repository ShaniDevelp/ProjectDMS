import "server-only";
import { and, eq, gt, lt, ne, sql } from "drizzle-orm";
import { authDb } from "@/db";
import { distributors, sessions, users, type UserRole } from "@/db/schema";
import { hashToken, newToken } from "./tokens";

export const SESSION_COOKIE = "dms_session";
export const SESSION_DAYS = 14;

export type SessionUser = {
  id: number;
  name: string;
  /** What they sign in with, for display: the email, or the phone number when the login has no email. */
  email: string;
  /** The role in use now: picked at sign-in or by switching. */
  role: UserRole;
  /** Every role this login may switch between. */
  roles: UserRole[];
  distributorId: number;
  distributorName: string;
  /** When its free trial ends and until when it has paid: together they decide the subscription (src/lib/billing.ts). */
  trialEndsAt: Date;
  paidUntil: string | null;
  plan: "trial" | "starter" | "growth" | "scale";
  /** Row of the salespersons master this login is tied to (salesperson role). */
  salespersonId: number | null;
  sessionId: number;
};

/** Create a session row for the user and return the raw cookie token (never stored). */
export async function createSession(userId: number, userAgent?: string | null, role?: UserRole | null): Promise<{ token: string; expiresAt: Date }> {
  const { token, hash } = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await authDb.insert(sessions).values({ userId, role: role ?? null, tokenHash: hash, expiresAt, userAgent: userAgent?.slice(0, 300) ?? null });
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
      email: sql<string>`coalesce(${users.email}, ${users.phone})`,
      mainRole: users.role,
      roles: users.roles,
      sessionRole: sessions.role,
      distributorId: users.distributorId,
      distributorName: distributors.name,
      trialEndsAt: distributors.trialEndsAt,
      paidUntil: distributors.paidUntil,
      plan: distributors.plan,
      salespersonId: users.salespersonId,
      sessionId: sessions.id,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(distributors, eq(distributors.id, users.distributorId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date()), eq(users.status, "active"), eq(distributors.active, true)));
  if (!row) return null;
  const { mainRole, sessionRole, roles: list, ...rest } = row;
  const roles = list?.length ? list : [mainRole];
  // A role taken away since sign-in falls back to the main one.
  const role = sessionRole && roles.includes(sessionRole) ? sessionRole : roles.includes(mainRole) ? mainRole : roles[0];
  return { ...rest, role, roles };
}

/** Use another of the user's roles in this session. */
export async function setSessionRole(sessionId: number, role: UserRole) {
  await authDb.update(sessions).set({ role }).where(eq(sessions.id, sessionId));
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
