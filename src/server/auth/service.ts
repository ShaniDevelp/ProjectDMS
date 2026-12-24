import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { authDb } from "@/db";
import { distributors, USER_ROLES, userTokens, users, type UserRole } from "@/db/schema";
import { normalizePhone } from "@/lib/phone";
import { normRoles } from "@/lib/roles";
import { DomainError } from "../util";
import { hashPassword, verifyDummy, verifyPassword } from "./password";
import { allow } from "./rate-limit";
import { destroyUserSessions } from "./session";
import { hashToken, newToken } from "./tokens";

export const emailSchema = z.string().trim().toLowerCase().max(254).email("Enter a valid email address");
export const passwordSchema = z.string().min(8, "Password must be at least 8 characters").max(128, "Password is too long (max 128)");

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;
export const INVITE_HOURS = 72;
const GENERIC_LOGIN_ERROR = "Invalid email/phone or password";

type Ctx = { ip: string; userAgent?: string | null };

const isUniqueViolation = (e: unknown) =>
  ((e as { cause?: { code?: string } })?.cause?.code ?? (e as { code?: string })?.code) === "23505";

export const signUpInput = z.object({
  distributorName: z.string().trim().min(2, "Business name is required").max(120),
  name: z.string().trim().min(1, "Your name is required").max(120),
  email: emailSchema,
  password: passwordSchema,
});

/** Public sign-up: creates a distributor (tenant) and its first admin. */
export async function signUp(input: unknown, ctx: Ctx) {
  const v = signUpInput.parse(input);
  if (v.password.toLowerCase() === v.email) throw new DomainError("Password must not be your email");
  if (!(await allow(`signup:${ctx.ip}`, 5, 3600))) throw new DomainError("Too many sign-ups from this network. Try again later.");
  const passwordHash = await hashPassword(v.password);
  try {
    return await authDb.transaction(async (tx) => {
      const [d] = await tx.insert(distributors).values({ name: v.distributorName }).returning();
      const [u] = await tx
        .insert(users)
        .values({ distributorId: d.id, name: v.name, email: v.email, role: "admin", status: "active", passwordHash })
        .returning();
      return u;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("An account with this email already exists. Sign in instead.");
    throw e;
  }
}

export const loginInput = z.object({
  /** Email or phone number (the field keeps its old name so older apps still work). */
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1, "Password is required").max(128),
  /** Which role to sign in as, for a login that has more than one. */
  role: z.enum(USER_ROLES).optional(),
});

/** All roles a user row may use. */
export const rolesOf = (u: { role: UserRole; roles?: UserRole[] | null }): UserRole[] => normRoles(u.roles?.length ? u.roles : [u.role]);

/**
 * The role to start a session with. A login with one role just gets it; with several, `wanted` must be one of them,
 * otherwise `choose` lists them so the sign-in page can ask.
 */
export function loginRole(u: { role: UserRole; roles?: UserRole[] | null }, wanted?: string | null): { role: UserRole } | { choose: UserRole[] } {
  const roles = rolesOf(u);
  if (roles.length === 1) return { role: roles[0] };
  if (wanted && (roles as string[]).includes(wanted)) return { role: wanted as UserRole };
  return { choose: roles };
}

/** The login an email or phone number belongs to, if any. */
export async function findLogin(id: string) {
  const email = id.includes("@") ? emailSchema.safeParse(id) : null;
  const phone = email ? null : normalizePhone(id);
  if (!email?.success && !phone) return undefined;
  const [u] = await authDb
    .select()
    .from(users)
    .where(email?.success ? eq(users.email, email.data) : eq(users.phone, phone!));
  return u;
}

/** Whether a password is just the person's own email or phone. */
export function isOwnLogin(pw: string, u: { email: string | null; phone?: string | null }) {
  const p = pw.trim().toLowerCase();
  return (!!u.email && p === u.email) || (!!u.phone && normalizePhone(p) === u.phone);
}

/** Verify credentials. Throws a generic error for any failure so emails and phones can't be probed. */
export async function login(input: unknown, ctx: Ctx) {
  const parsed = loginInput.safeParse(input);
  if (!parsed.success) throw new DomainError(GENERIC_LOGIN_ERROR);
  const { email, password } = parsed.data;
  if (!(await allow(`login:${ctx.ip}`, 30, 900))) throw new DomainError("Too many attempts. Try again in a few minutes.");

  const u = await findLogin(email);
  if (!u || !u.passwordHash) {
    await verifyDummy(password);
    throw new DomainError(GENERIC_LOGIN_ERROR);
  }
  if (u.lockedUntil && u.lockedUntil > new Date()) {
    throw new DomainError(`Too many failed attempts. Try again in ${LOCK_MINUTES} minutes.`);
  }
  if (!(await verifyPassword(password, u.passwordHash))) {
    const [after] = await authDb
      .update(users)
      .set({ failedLogins: sql`${users.failedLogins} + 1` })
      .where(eq(users.id, u.id))
      .returning({ n: users.failedLogins });
    if (after.n >= MAX_FAILED_LOGINS) {
      await authDb
        .update(users)
        .set({ failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) })
        .where(eq(users.id, u.id));
    }
    throw new DomainError(GENERIC_LOGIN_ERROR);
  }
  const [d] = await authDb.select({ active: distributors.active }).from(distributors).where(eq(distributors.id, u.distributorId));
  if (u.status !== "active" || !d?.active) throw new DomainError("This account is disabled. Contact your administrator.");

  await authDb.update(users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(users.id, u.id));
  return u;
}

// ───────────────────────── one-time links (invite / reset) ─────────────────────────

/** New link for a user. Any earlier unused link for them stops working. */
export async function issueToken(userId: number, kind: "invite" | "reset", createdBy: number | null) {
  const { token, hash } = newToken();
  const expiresAt = new Date(Date.now() + INVITE_HOURS * 3_600_000);
  await authDb.transaction(async (tx) => {
    await tx.delete(userTokens).where(and(eq(userTokens.userId, userId), isNull(userTokens.usedAt)));
    await tx.insert(userTokens).values({ userId, kind, tokenHash: hash, expiresAt, createdBy });
  });
  return { token, expiresAt };
}

export type TokenInfo = {
  kind: "invite" | "reset";
  userId: number;
  name: string;
  email: string | null;
  phone: string | null;
  role: UserRole;
  distributorName: string;
};

/** Who a link is for, or null if it is unknown, used, expired, or the account is disabled. */
export async function peekToken(token: string): Promise<TokenInfo | null> {
  if (!token || token.length > 200) return null;
  const [row] = await authDb
    .select({
      kind: userTokens.kind,
      userId: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      role: users.role,
      status: users.status,
      distributorName: distributors.name,
      expiresAt: userTokens.expiresAt,
      usedAt: userTokens.usedAt,
    })
    .from(userTokens)
    .innerJoin(users, eq(users.id, userTokens.userId))
    .innerJoin(distributors, eq(distributors.id, users.distributorId))
    .where(eq(userTokens.tokenHash, hashToken(token)));
  if (!row || row.usedAt || row.expiresAt <= new Date() || row.status === "disabled") return null;
  return { kind: row.kind, userId: row.userId, name: row.name, email: row.email, phone: row.phone, role: row.role, distributorName: row.distributorName };
}

/** Use a link to set a password. Single use; also signs the user out everywhere else. */
export async function consumeToken(token: string, password: string) {
  const pw = passwordSchema.parse(password);
  const info = await peekToken(token);
  if (!info) throw new DomainError("This link is invalid or has expired. Ask your administrator for a new one.");
  if (isOwnLogin(pw, info)) throw new DomainError("Password must not be your email or phone");
  const passwordHash = await hashPassword(pw);
  const user = await authDb.transaction(async (tx) => {
    // Claim atomically so two simultaneous uses can't both succeed.
    const claimed = await tx
      .update(userTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(userTokens.tokenHash, hashToken(token)), isNull(userTokens.usedAt), sql`${userTokens.expiresAt} > now()`))
      .returning({ userId: userTokens.userId });
    if (!claimed.length) throw new DomainError("This link is invalid or has expired. Ask your administrator for a new one.");
    const [u] = await tx
      .update(users)
      .set({ passwordHash, status: "active", failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() })
      .where(eq(users.id, claimed[0].userId))
      .returning();
    return u;
  });
  await destroyUserSessions(user.id);
  return user;
}

/** Signed-in user changes their own password; their other sessions are signed out. */
export async function changePassword(userId: number, current: string, next: string, keepSessionId: number) {
  const pw = passwordSchema.parse(next);
  const [u] = await authDb.select().from(users).where(eq(users.id, userId));
  if (!u?.passwordHash || !(await verifyPassword(current, u.passwordHash))) throw new DomainError("Current password is incorrect");
  if (isOwnLogin(pw, u)) throw new DomainError("Password must not be your email or phone");
  await authDb.update(users).set({ passwordHash: await hashPassword(pw) }).where(eq(users.id, userId));
  await destroyUserSessions(userId, keepSessionId);
}
