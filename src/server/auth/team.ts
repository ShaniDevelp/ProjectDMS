import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { authDb, db, runAsTenant } from "@/db";
import { salespersons, USER_ROLES, userTokens, users, type UserRole } from "@/db/schema";
import { PLAN_LABEL, PLAN_LIMITS } from "@/lib/billing";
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

const ROLE_WORD: Record<UserRole, string> = { admin: "an administrator", salesperson: "a salesperson", delivery: "a delivery rider", owner: "the owner" };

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
  if (!has.includes(role) && !opts.syncRole) throw new DomainError(`${emp.name} is not ${ROLE_WORD[role]}. Pick an employee with that role, or change their role on the Team page.`);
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

/** A business has one owner login. Throws when someone else already holds it (disabled logins don't count). */
async function assertNoOtherOwner(actor: SessionUser, exceptUserId?: number) {
  const [o] = await authDb
    .select({ name: users.name })
    .from(users)
    .where(and(eq(users.distributorId, actor.distributorId), eq(users.role, "owner"), ne(users.status, "disabled"), exceptUserId ? ne(users.id, exceptUserId) : undefined))
    .limit(1);
  if (o) throw new DomainError(`${o.name} is already the owner. A business can have only one owner.`);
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
    if (c.constraint === "users_one_owner_uq") throw new DomainError("A business can have only one owner.");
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

/** A login that is not disabled uses one seat of the plan. Throws when the plan has none left (existing logins are never touched). */
export async function assertLoginRoom(actor: SessionUser) {
  const max = PLAN_LIMITS[actor.plan].logins;
  if (max === null) return;
  const [{ n }] = await authDb.select({ n: sql<number>`count(*)::int` }).from(users).where(and(eq(users.distributorId, actor.distributorId), ne(users.status, "disabled")));
  if (n >= max) {
    throw new DomainError(`The ${PLAN_LABEL[actor.plan]} plan allows ${max} logins and you have ${n}. Upgrade your plan on the Subscription page to add more.`);
  }
}

/** Create a login in `invited` state and a one-time link for the person to set their own password. */
export async function inviteUser(actor: SessionUser, input: unknown) {
  const v = inviteInput.parse(input);
  await assertLoginRoom(actor);
  if (v.role === "owner") await assertNoOtherOwner(actor);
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

type PersonRef = { employeeId?: number | null; userId?: number | null };

async function personTarget(actor: SessionUser, input: PersonRef) {
  const employeeId = input.employeeId ?? null;
  const userId = input.userId ?? null;
  if (!employeeId && !userId) throw new DomainError("Person not found");
  if (userId === actor.id) throw new DomainError("You cannot delete yourself");
  const u = userId ? await targetOf(actor, userId) : null;
  return { employeeId, u };
}

/** What deleting this person would also delete (counts for the warning). Changes nothing. */
export async function deletePersonPreview(actor: SessionUser, input: PersonRef) {
  const { employeeId, u } = await personTarget(actor, input);
  const { personRecords } = await import("../person-delete");
  const r = await runAsTenant(actor.distributorId, () => db.transaction((tx) => personRecords(tx, employeeId, u?.id ?? null)));
  return { orders: r.orders.length, invoices: r.invoices.length, returns: r.returns.length, receipts: r.receipts.length, deliveries: r.deliveries.length, shops: r.shops };
}

/**
 * Remove a person for good: their login, their employee record and every record tied to them (orders, bills,
 * returns, receipts, deliveries). Documents are cancelled first, so stock and shop balances move back as a cancel
 * would, then deleted. All or nothing for the business records; the login goes last.
 */
export async function deletePerson(actor: SessionUser, input: PersonRef) {
  const { employeeId, u } = await personTarget(actor, input);
  const { wipePerson } = await import("../person-delete");
  await runAsTenant(actor.distributorId, () => db.transaction((tx) => wipePerson(tx, employeeId, u?.id ?? null)));
  if (u) await authDb.delete(users).where(and(eq(users.id, u.id), eq(users.distributorId, actor.distributorId)));
}

/**
 * Platform owner only (checked by the caller): a reset link for an admin of any business, for when
 * the business's own admins are locked out. Invite link instead if that admin never set a password.
 */
export async function adminLink(createdBy: number, userId: number) {
  const [u] = await authDb.select().from(users).where(eq(users.id, userId));
  if (!u || !(u.role === "admin" || u.roles.includes("admin"))) throw new DomainError("Admin not found");
  if (u.status === "disabled") throw new DomainError("This login is switched off");
  const kind: "invite" | "reset" = u.passwordHash ? "reset" : "invite";
  const link = await issueToken(u.id, kind, createdBy);
  return { user: u, kind, ...link };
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
  if (v.role === "owner" && u.status !== "disabled") await assertNoOtherOwner(actor, u.id);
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
    if (u.status === "disabled") await assertLoginRoom(actor);
    if (u.status === "disabled" && u.role === "owner") await assertNoOtherOwner(actor, u.id);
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

// ───────────────────────── one Team page: a person and their login together ─────────────────────────

/** A person on the Team page: an employee, their login (if any), or both. */
export type TeamPerson = {
  /** Stable key: "e<employeeId>" or "u<userId>" for a login that has no employee yet. */
  key: string;
  employeeId: number | null;
  userId: number | null;
  name: string;
  phone: string | null;
  roles: UserRole[];
  territoryIds: number[];
  areas: string | null;
  active: boolean;
  customerCount: number;
  salesMonth: number;
  owed: number;
  login: {
    status: "invited" | "active" | "disabled";
    email: string | null;
    phone: string | null;
    lastLoginAt: Date | null;
    linkExpiresAt: Date | null;
  } | null;
};

/** Everyone on the team: employees joined with their logins, plus logins that have no employee (e.g. the first admin). */
export async function listPeople(actor: SessionUser): Promise<TeamPerson[]> {
  const [logins, emps] = await Promise.all([
    listTeam(actor),
    runAsTenant(actor.distributorId, async () => {
      const { mastersList } = await import("../queries");
      return (await mastersList("salespersons")) as Record<string, unknown>[];
    }),
  ]);
  const byEmp = new Map(logins.filter((l) => l.salespersonId).map((l) => [l.salespersonId!, l]));
  const loginOf = (l: TeamMember | undefined) =>
    l ? { status: l.status, email: l.email, phone: l.phone, lastLoginAt: l.lastLoginAt, linkExpiresAt: l.linkExpiresAt } : null;
  const people: TeamPerson[] = emps.map((e) => {
    const id = Number(e.id);
    const l = byEmp.get(id);
    const roles = normRoles(Array.isArray(e.roles) && e.roles.length ? (e.roles as string[]) : [String(e.role)]);
    return {
      key: `e${id}`,
      employeeId: id,
      userId: l?.id ?? null,
      name: String(e.name),
      phone: (e.phone as string | null) ?? null,
      roles,
      territoryIds: Array.isArray(e.territory_ids) ? (e.territory_ids as number[]).map(Number) : [],
      areas: (e.areas as string | null) ?? null,
      active: Boolean(e.active),
      customerCount: Number(e.customer_count ?? 0),
      salesMonth: Number(e.sales_month ?? 0),
      owed: Number(e.owed ?? 0),
      login: loginOf(l),
    };
  });
  const empIds = new Set(people.map((p) => p.employeeId));
  for (const l of logins) {
    if (l.salespersonId && empIds.has(l.salespersonId)) continue;
    people.push({
      key: `u${l.id}`,
      employeeId: null,
      userId: l.id,
      name: l.name,
      phone: l.phone,
      roles: l.roles,
      territoryIds: [],
      areas: null,
      active: l.status !== "disabled",
      customerCount: 0,
      salesMonth: 0,
      owed: 0,
      login: loginOf(l),
    });
  }
  return people.sort((a, b) => a.name.localeCompare(b.name));
}

export const personInput = z.object({
  employeeId: z.coerce.number().int().positive().optional().nullable(),
  userId: z.coerce.number().int().positive().optional().nullable(),
  name: z.string().trim().min(1, "Name is required").max(120),
  phone: z.string().trim().max(40).optional().nullable(),
  roles: z.array(z.enum(USER_ROLES, { error: "Unknown role" })).min(1, "Pick a role"),
  territoryIds: z.array(z.coerce.number().int().positive()).default([]),
  active: z.boolean().default(true),
  /** Can sign in to the website / app, with `email` and/or the phone above. */
  canSignIn: z.boolean().default(false),
  email: loginIds.email,
});

/**
 * Add or edit a person and their login in one go: the employee row (name, phone, roles, areas, active) and the
 * login (email/phone, on or off). A new login comes back with its one-time invite link.
 */
export async function savePerson(actor: SessionUser, input: unknown) {
  const v = personInput.parse(input);
  const roles = normRoles(v.roles);
  if (!roles.length) throw new DomainError("Pick a role");
  const byEmployee = async (empId: number) =>
    (await authDb.select().from(users).where(and(eq(users.distributorId, actor.distributorId), eq(users.salespersonId, empId))).limit(1))[0] ?? null;
  const existing = v.userId ? await targetOf(actor, v.userId) : v.employeeId ? await byEmployee(v.employeeId) : null;
  if (existing && v.employeeId && existing.salespersonId && existing.salespersonId !== v.employeeId) throw new DomainError("User not found");
  const signIn = v.canSignIn && v.active;

  // Administrator rules, checked before anything is saved.
  if (existing?.id === actor.id) {
    if (!roles.includes("admin")) throw new DomainError("You can't remove your own admin role");
    if (!signIn) throw new DomainError("You can't turn off your own login");
  }
  if (existing?.role === "admin" && existing.status === "active" && (!roles.includes("admin") || !signIn) && (await otherActiveAdmins(actor, existing.id)) === 0) {
    throw new DomainError("Keep at least one active admin");
  }

  // A new login, or a disabled one coming back, needs a free seat on the plan.
  if (signIn && (!existing || existing.status === "disabled")) await assertLoginRoom(actor);
  if (signIn && roles.includes("owner")) await assertNoOtherOwner(actor, existing?.id);

  // Login ids: the email and/or the person's phone. When signing in, at least one; checked for duplicates first.
  const ids = { email: v.email ?? null, phone: normalizePhone(v.phone) };
  if (signIn && v.phone?.trim() && !ids.phone && !ids.email) throw new DomainError("Enter a valid phone number, e.g. 0300 1234567, or an email");
  if (signIn) {
    if (!ids.email && !ids.phone) throw new DomainError(NEED_ONE_MSG);
    const clash = await authDb
      .select({ email: users.email, phone: users.phone })
      .from(users)
      .where(
        and(
          sql`(${ids.email ? sql`${users.email} = ${ids.email}` : sql`false`} OR ${ids.phone ? sql`${users.phone} = ${ids.phone}` : sql`false`})`,
          existing ? ne(users.id, existing.id) : undefined,
        ),
      )
      .limit(1);
    if (clash.length) {
      throw new DomainError(ids.email && clash[0].email === ids.email ? "A login with this email already exists" : "A login with this phone number already exists");
    }
  }

  // 1. The employee (a login without one gets an employee now).
  const empId = v.employeeId ?? existing?.salespersonId ?? undefined;
  const emp = await runAsTenant(actor.distributorId, async () => {
    const { saveSalesperson } = await import("../masters");
    return saveSalesperson({ name: v.name, phone: v.phone ?? "", roles, territoryIds: v.territoryIds, active: v.active }, empId, { team: true });
  });

  // 2. The login.
  const login = existing ?? (await byEmployee(emp.id));
  if (!login) {
    if (!signIn) return { employeeId: emp.id, userId: null, link: null };
    let user;
    try {
      [user] = await authDb
        .insert(users)
        .values({ distributorId: actor.distributorId, name: emp.name, ...ids, role: roles[0], roles, status: "invited", salespersonId: emp.id })
        .returning();
    } catch (e) {
      takenError(e);
    }
    const link = await issueToken(user.id, "invite", actor.id);
    return { employeeId: emp.id, userId: user.id, link: { ...link, kind: "invite" as const, name: user.name, phone: user.phone } };
  }

  const before = normRoles(login.roles?.length ? login.roles : [login.role]);
  const main = roles.includes(login.role) ? login.role : roles[0];
  if (!signIn) {
    if (login.status === "invited" && !login.passwordHash) {
      await authDb.delete(userTokens).where(eq(userTokens.userId, login.id));
      await authDb.delete(users).where(eq(users.id, login.id));
      return { employeeId: emp.id, userId: null, link: null };
    }
    await authDb.update(users).set({ name: emp.name, role: main, roles, salespersonId: emp.id, status: "disabled" }).where(eq(users.id, login.id));
    await destroyUserSessions(login.id);
    return { employeeId: emp.id, userId: login.id, link: null };
  }
  const status = login.status === "disabled" ? (login.passwordHash ? "active" : "invited") : login.status;
  await authDb
    .update(users)
    .set({ name: emp.name, role: main, roles, salespersonId: emp.id, status, ...ids, ...(login.status === "disabled" ? { failedLogins: 0, lockedUntil: null } : {}) })
    .where(eq(users.id, login.id))
    .catch(takenError);
  if (before.join() !== roles.join() || main !== login.role) await destroyUserSessions(login.id, login.id === actor.id ? actor.sessionId : undefined);
  return { employeeId: emp.id, userId: login.id, link: null };
}
