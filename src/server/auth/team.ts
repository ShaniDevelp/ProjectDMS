import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { authDb, db, runAsTenant } from "@/db";
import { salespersons, USER_ROLES, userTokens, users, type UserRole } from "@/db/schema";
import { DomainError } from "../util";
import { emailSchema, issueToken } from "./service";
import { destroyUserSessions, type SessionUser } from "./session";

/** Every function here acts for an admin (`actor`) and can only ever touch that admin's own distributor. */

export type TeamMember = {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  status: "invited" | "active" | "disabled";
  salespersonId: number | null;
  salespersonName: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  /** Expiry of the open invite/reset link, if any. */
  linkExpiresAt: Date | null;
};

export async function listTeam(actor: SessionUser): Promise<TeamMember[]> {
  const rows = await authDb
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      status: users.status,
      salespersonId: users.salespersonId,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
      linkExpiresAt: sql<Date | null>`(SELECT max(t.expires_at) FROM user_tokens t WHERE t.user_id = ${users.id} AND t.used_at IS NULL AND t.expires_at > now())`,
    })
    .from(users)
    .where(eq(users.distributorId, actor.distributorId))
    .orderBy(asc(users.role), asc(users.name));
  const sp = await runAsTenant(actor.distributorId, () => db.select({ id: salespersons.id, name: salespersons.name }).from(salespersons));
  const spName = new Map(sp.map((s) => [s.id, s.name]));
  return rows.map((r) => ({
    ...r,
    linkExpiresAt: r.linkExpiresAt ? new Date(r.linkExpiresAt) : null,
    salespersonName: r.salespersonId ? (spName.get(r.salespersonId) ?? null) : null,
  }));
}

async function checkSalesperson(actor: SessionUser, id: number | null | undefined) {
  if (!id) return null;
  // Tenant-scoped read: another distributor's salesperson id simply doesn't exist here.
  const [row] = await runAsTenant(actor.distributorId, () => db.select({ id: salespersons.id }).from(salespersons).where(eq(salespersons.id, id)));
  if (!row) throw new DomainError("Unknown salesperson");
  return row.id;
}

async function targetOf(actor: SessionUser, userId: number) {
  const [u] = await authDb.select().from(users).where(and(eq(users.id, userId), eq(users.distributorId, actor.distributorId)));
  if (!u) throw new DomainError("User not found");
  return u;
}

async function otherActiveAdmins(actor: SessionUser, exceptUserId: number) {
  const [r] = await authDb
    .select({ n: sql<number>`count(*)::int` })
    .from(users)
    .where(and(eq(users.distributorId, actor.distributorId), eq(users.role, "admin"), eq(users.status, "active"), ne(users.id, exceptUserId)));
  return r.n;
}

export const inviteInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  email: emailSchema,
  role: z.enum(USER_ROLES),
  salespersonId: z.coerce.number().int().positive().optional().nullable(),
});

/** Create a login in `invited` state and a one-time link for the person to set their own password. */
export async function inviteUser(actor: SessionUser, input: unknown) {
  const v = inviteInput.parse(input);
  const salespersonId = v.role === "salesperson" ? await checkSalesperson(actor, v.salespersonId) : null;
  let user;
  try {
    [user] = await authDb
      .insert(users)
      .values({ distributorId: actor.distributorId, name: v.name, email: v.email, role: v.role, status: "invited", salespersonId })
      .returning();
  } catch (e) {
    const code = (e as { cause?: { code?: string } })?.cause?.code ?? (e as { code?: string })?.code;
    if (code === "23505") throw new DomainError("A login with this email already exists");
    throw e;
  }
  const link = await issueToken(user.id, "invite", actor.id);
  return { user, ...link };
}

/** Fresh link: an invite for someone who hasn't joined yet, a password reset for someone who has. */
export async function newLink(actor: SessionUser, userId: number) {
  const u = await targetOf(actor, userId);
  if (u.status === "disabled") throw new DomainError("Re-enable this login first");
  const link = await issueToken(u.id, u.passwordHash ? "reset" : "invite", actor.id);
  return { user: u, kind: (u.passwordHash ? "reset" : "invite") as "invite" | "reset", ...link };
}

export const updateInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  role: z.enum(USER_ROLES),
  salespersonId: z.coerce.number().int().positive().optional().nullable(),
});

export async function updateUser(actor: SessionUser, userId: number, input: unknown) {
  const v = updateInput.parse(input);
  const u = await targetOf(actor, userId);
  if (u.role === "admin" && v.role !== "admin" && u.status === "active" && (await otherActiveAdmins(actor, u.id)) === 0) {
    throw new DomainError("Keep at least one active admin");
  }
  if (u.id === actor.id && v.role !== "admin") throw new DomainError("You can't remove your own admin role");
  const salespersonId = v.role === "salesperson" ? await checkSalesperson(actor, v.salespersonId) : null;
  await authDb.update(users).set({ name: v.name, role: v.role, salespersonId }).where(eq(users.id, u.id));
  // Role changed → drop their sessions so the new permissions apply from the next sign-in.
  if (u.role !== v.role) await destroyUserSessions(u.id);
}

export async function setActive(actor: SessionUser, userId: number, active: boolean) {
  const u = await targetOf(actor, userId);
  if (!active) {
    if (u.id === actor.id) throw new DomainError("You can't disable your own login");
    if (u.role === "admin" && u.status === "active" && (await otherActiveAdmins(actor, u.id)) === 0) {
      throw new DomainError("Keep at least one active admin");
    }
    await authDb.update(users).set({ status: "disabled" }).where(eq(users.id, u.id));
    await destroyUserSessions(u.id);
  } else {
    await authDb.update(users).set({ status: u.passwordHash ? "active" : "invited", failedLogins: 0, lockedUntil: null }).where(eq(users.id, u.id));
  }
}

/** Remove a login that never joined (invite sent to the wrong person, etc.). */
export async function revokeInvite(actor: SessionUser, userId: number) {
  const u = await targetOf(actor, userId);
  if (u.status !== "invited" || u.passwordHash) throw new DomainError("Only pending invites can be removed. Disable the login instead.");
  await authDb.delete(userTokens).where(eq(userTokens.userId, u.id));
  await authDb.delete(users).where(eq(users.id, u.id));
}
