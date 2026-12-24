import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { authDb, db, runAsTenant } from "@/db";
import { salespersons, USER_ROLES, userTokens, users, type UserRole } from "@/db/schema";
import { normalizePhone } from "@/lib/phone";
import { normRoles } from "@/lib/roles";
import { DomainError } from "../util";
import { emailSchema, issueToken } from "./service";
import { destroyUserSessions, type SessionUser } from "./session";

/** Every function here acts for an admin (`actor`) and can only ever touch that admin's own distributor. */

export type TeamMember = {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  role: UserRole;
  /** Every role of the login (salesperson + delivery can be combined). */
  roles: UserRole[];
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
      phone: users.phone,
      role: users.role,
      roles: users.roles,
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
    roles: normRoles(r.roles?.length ? r.roles : [r.role]),
    linkExpiresAt: r.linkExpiresAt ? new Date(r.linkExpiresAt) : null,
    salespersonName: r.salespersonId ? (spName.get(r.salespersonId) ?? null) : null,
  }));
}

const ROLE_WORD: Record<UserRole, string> = { admin: "an administrator", salesperson: "a salesperson", delivery: "a delivery rider" };

/**
 * Every login belongs to one employee (Setup → Employees) who has that role, and an employee has at most one login.
 * The login gets all of the employee's roles. `syncRole`: editing a login's role may carry its own employee along to the new role.
 */
async function checkEmployee(actor: SessionUser, id: number | null | undefined, role: UserRole, opts: { exceptUserId?: number; syncRole?: boolean } = {}) {
  if (!id) throw new DomainError("Pick the employee this login is for");
  // Tenant-scoped read: another distributor's employee id simply doesn't exist here.
  const [emp] = await runAsTenant(actor.distributorId, () =>
    db.select({ id: salespersons.id, name: salespersons.name, role: salespersons.role, roles: salespersons.roles, active: salespersons.active }).from(salespersons).where(eq(salespersons.id, id)),
  );
  if (!emp) throw new DomainError("Unknown employee");
  const has = normRoles(emp.roles?.length ? emp.roles : [emp.role]);
  if (!has.includes(role) && !opts.syncRole) throw new DomainError(`${emp.name} is not ${ROLE_WORD[role]}. Pick an employee with that role, or change their role in Setup → Employees.`);
  const [taken] = await authDb
    .select({ id: users.id, login: sql<string>`coalesce(${users.email}, ${users.phone})` })
    .from(users)
    .where(and(eq(users.distributorId, actor.distributorId), eq(users.salespersonId, emp.id), opts.exceptUserId ? ne(users.id, opts.exceptUserId) : undefined))
    .limit(1);
  if (taken) throw new DomainError(`${emp.name} already has a login (${taken.login}).`);
  if (!has.includes(role)) {
    await runAsTenant(actor.distributorId, () => db.update(salespersons).set({ role, roles: [role] }).where(eq(salespersons.id, emp.id)));
    return { ...emp, roles: [role] };
  }
  return { ...emp, roles: has };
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

/** Email and/or phone: what the person signs in with. At least one; blanks mean "none". */
const loginIds = {
  email: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), emailSchema.optional()),
  phone: z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (!v?.trim()) return undefined;
      const p = normalizePhone(v);
      if (!p) ctx.addIssue({ code: "custom", message: "Enter a valid phone number, e.g. 0300 1234567" });
      return p ?? undefined;
    }),
};
const needOne = (v: { email?: string; phone?: string }) => !!(v.email || v.phone);
const NEED_ONE_MSG = "Enter an email or a phone number";

/** A unique index hit on insert/update: which login id is already taken. */
function takenError(e: unknown): never {
  const c = (e as { cause?: { code?: string; constraint?: string } })?.cause ?? (e as { code?: string; constraint?: string });
  if (c?.code === "23505") {
    throw new DomainError(c.constraint === "users_phone_uq" ? "A login with this phone number already exists" : "A login with this email already exists");
  }
  throw e;
}

export const inviteInput = z
  .object({
    role: z.enum(USER_ROLES, { error: "Pick a role" }),
    /** The employee this login is for (Setup → Employees). Their name becomes the login's name. */
    salespersonId: z.coerce.number({ error: "Pick the employee this login is for" }).int().positive("Pick the employee this login is for"),
    ...loginIds,
  })
  .refine(needOne, { message: NEED_ONE_MSG, path: ["email"] });

/** Create a login in `invited` state and a one-time link for the person to set their own password. */
export async function inviteUser(actor: SessionUser, input: unknown) {
  const v = inviteInput.parse(input);
  const emp = await checkEmployee(actor, v.salespersonId, v.role);
  let user;
  try {
    [user] = await authDb
      .insert(users)
      .values({
        distributorId: actor.distributorId,
        name: emp.name,
        email: v.email ?? null,
        phone: v.phone ?? null,
        role: v.role,
        roles: emp.roles,
        status: "invited",
        salespersonId: emp.id,
      })
      .returning();
  } catch (e) {
    takenError(e);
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

/** Email/phone are optional here: leave both out to keep the current ones. */
export const updateInput = z.object({
  role: z.enum(USER_ROLES, { error: "Pick a role" }),
  salespersonId: z.coerce.number({ error: "Pick the employee this login is for" }).int().positive("Pick the employee this login is for"),
  ...loginIds,
});

export async function updateUser(actor: SessionUser, userId: number, input: unknown) {
  const v = updateInput.parse(input);
  const raw = (input ?? {}) as Record<string, unknown>;
  const ids = "email" in raw || "phone" in raw ? { email: v.email ?? null, phone: v.phone ?? null } : {};
  if ("email" in ids && !needOne({ email: ids.email ?? undefined, phone: ids.phone ?? undefined })) throw new DomainError(NEED_ONE_MSG);
  const u = await targetOf(actor, userId);
  if (u.role === "admin" && v.role !== "admin" && u.status === "active" && (await otherActiveAdmins(actor, u.id)) === 0) {
    throw new DomainError("Keep at least one active admin");
  }
  if (u.id === actor.id && v.role !== "admin") throw new DomainError("You can't remove your own admin role");
  // Keeping the same employee while changing the role moves that employee to the new role too.
  const emp = await checkEmployee(actor, v.salespersonId, v.role, { exceptUserId: u.id, syncRole: v.salespersonId === u.salespersonId });
  await authDb
    .update(users)
    .set({ name: emp.name, role: v.role, roles: emp.roles, salespersonId: emp.id, ...ids })
    .where(eq(users.id, u.id))
    .catch(takenError);
  // Roles changed → drop their sessions so the new permissions apply from the next sign-in.
  const before = normRoles(u.roles?.length ? u.roles : [u.role]);
  if (u.role !== v.role || before.join() !== emp.roles.join()) await destroyUserSessions(u.id);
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
