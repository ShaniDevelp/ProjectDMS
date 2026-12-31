import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDocAction, saveMasterAction } from "@/app/actions";
import { authDb, db, runAsTenant, setTenantOverride } from "@/db";
import { distributors, items, salespersons, sessions, userTokens, users } from "@/db/schema";
import { authorize, AuthError } from "@/server/auth/dal";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { allow } from "@/server/auth/rate-limit";
import { changePassword, consumeToken, login, loginRole, peekToken, signUp } from "@/server/auth/service";
import { createSession, destroyUserSessions, findSessionUser, setSessionRole } from "@/server/auth/session";
import { deliveryMen } from "@/server/delivery";
import { formOptions } from "@/server/queries";
import { adminLink, deletePerson, inviteUser, listPeople, listTeam, newLink, revokeInvite, savePerson, setActive, updateUser } from "@/server/auth/team";
import { saveItem, saveSalesperson } from "@/server/masters";
import { normalizePhone } from "@/lib/phone";
import { normRoles } from "@/lib/roles";
import { closeDb, makeUser, newTenant, resetDb, tokenFor } from "./helpers";

const jar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (jar.token && n === "dms_session" ? { name: n, value: jar.token } : undefined), set() {}, delete() {} }),
  headers: async () => new Headers(),
}));

const ctx = { ip: "10.0.0.1" };
const PW = "correct horse battery";

beforeEach(async () => {
  await resetDb();
  jar.token = undefined;
});
afterAll(closeDb);

const asSession = async (userId: number) => {
  const { token } = await createSession(userId);
  const u = await findSessionUser(token);
  return u!;
};

describe("passwords", () => {
  it("hash is salted and verifies only the right password", async () => {
    const a = await hashPassword(PW);
    const b = await hashPassword(PW);
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword(PW, a)).toBe(true);
    expect(await verifyPassword("wrong password", a)).toBe(false);
    expect(await verifyPassword(PW, "garbage")).toBe(false);
  });
});

describe("sign-up and login", () => {
  it("sign-up creates a distributor and its admin; login works; email is case-insensitive", async () => {
    const u = await signUp({ distributorName: "Al Madina", name: "Owner", email: "Owner@Example.com", password: PW }, ctx);
    expect(u.role).toBe("admin");
    expect(u.email).toBe("owner@example.com");
    expect(u.passwordHash).not.toContain(PW);
    const again = await login({ email: "OWNER@example.com", password: PW }, ctx);
    expect(again.id).toBe(u.id);
  });

  it("rejects duplicate emails, weak passwords and bad emails", async () => {
    await signUp({ distributorName: "Alpha Co", name: "A", email: "a@example.com", password: PW }, ctx);
    await expect(signUp({ distributorName: "Other", name: "B", email: "A@example.com", password: PW }, ctx)).rejects.toThrow(/already exists/);
    await expect(signUp({ distributorName: "Other", name: "B", email: "b@example.com", password: "short" }, ctx)).rejects.toThrow();
    await expect(signUp({ distributorName: "Other", name: "B", email: "not-an-email", password: PW }, ctx)).rejects.toThrow();
  });

  it("gives the same generic error for unknown email and wrong password", async () => {
    await signUp({ distributorName: "Alpha Co", name: "A", email: "a@example.com", password: PW }, ctx);
    const unknown = await login({ email: "nobody@example.com", password: PW }, ctx).catch((e) => e.message);
    const wrong = await login({ email: "a@example.com", password: "nope nope nope" }, ctx).catch((e) => e.message);
    expect(unknown).toBe("Invalid email/phone or password");
    expect(wrong).toBe(unknown);
  });

  it("locks the account after repeated failures, even for the right password", async () => {
    await signUp({ distributorName: "Alpha Co", name: "A", email: "a@example.com", password: PW }, ctx);
    for (let i = 0; i < 5; i++) await login({ email: "a@example.com", password: "bad bad bad bad" }, ctx).catch(() => {});
    await expect(login({ email: "a@example.com", password: PW }, ctx)).rejects.toThrow(/Too many failed attempts/);
    // an admin-side unlock is not needed: the lock expires
    await authDb.update(users).set({ lockedUntil: new Date(Date.now() - 1000) }).where(eq(users.email, "a@example.com"));
    await expect(login({ email: "a@example.com", password: PW }, ctx)).resolves.toBeTruthy();
  });

  it("disabled users cannot sign in", async () => {
    const d = await newTenant("D");
    const u = await makeUser(d.id, { status: "disabled", email: "x@example.com" });
    await expect(login({ email: u.email, password: PW }, ctx)).rejects.toThrow(/disabled/);
  });

  it("rate limiter blocks after max hits in the window", async () => {
    const r = [];
    for (let i = 0; i < 4; i++) r.push(await allow("t:key", 3, 60));
    expect(r).toEqual([true, true, true, false]);
  });
});

describe("sessions", () => {
  it("only the raw token works, expiry and disabling end the session", async () => {
    const d = await newTenant("D");
    const u = await makeUser(d.id);
    const { token } = await createSession(u.id);
    const [stored] = await authDb.select().from(sessions);
    expect(stored.tokenHash).not.toBe(token); // never stored in the clear
    expect((await findSessionUser(token))?.id).toBe(u.id);
    expect(await findSessionUser("bogus")).toBeNull();

    await authDb.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await findSessionUser(token)).toBeNull();

    const t2 = (await createSession(u.id)).token;
    await authDb.update(users).set({ status: "disabled" }).where(eq(users.id, u.id));
    expect(await findSessionUser(t2)).toBeNull();
  });

  it("destroyUserSessions can keep the current session", async () => {
    const d = await newTenant("D");
    const u = await makeUser(d.id);
    const a = await asSession(u.id);
    const b = await asSession(u.id);
    await destroyUserSessions(u.id, a.sessionId);
    expect(await authDb.select().from(sessions)).toHaveLength(1);
    expect((await authDb.select().from(sessions))[0].id).toBe(a.sessionId);
    expect(b.sessionId).not.toBe(a.sessionId);
  });
});

/** An employee (Setup → Employees) in a distributor; every login is made for one. */
const emp = (distributorId: number, name: string, role: "admin" | "salesperson" | "delivery") =>
  runAsTenant(distributorId, () => saveSalesperson({ name, role }));

describe("plan login limit", () => {
  it("stops new logins once the plan is full, and frees a seat when one is disabled", async () => {
    const t = await newTenant("Capped");
    const first = await makeUser(t.id); // the admin: seat 1 of 5 (Starter)
    await authDb.update(distributors).set({ plan: "starter" }).where(eq(distributors.id, t.id));
    const admin = await asSession(first.id);
    const logins: number[] = [];
    for (let i = 1; i < 5; i++) {
      const e = await emp(admin.distributorId, `P${i}`, "salesperson");
      logins.push((await inviteUser(admin, { email: `p${i}@example.com`, role: "salesperson", salespersonId: e.id })).user.id);
    }
    const extra = await emp(admin.distributorId, "Extra", "salesperson");
    await expect(inviteUser(admin, { email: "extra@example.com", role: "salesperson", salespersonId: extra.id })).rejects.toThrow(/Starter plan allows 5 logins/);
    await expect(savePerson(admin, { name: "Extra Two", roles: ["salesperson"], canSignIn: true, email: "extra2@example.com" })).rejects.toThrow(/allows 5 logins/);

    await setActive(admin, logins[0], false);
    await inviteUser(admin, { email: "extra@example.com", role: "salesperson", salespersonId: extra.id });
    await expect(setActive(admin, logins[0], true)).rejects.toThrow(/allows 5 logins/);
  });
});

describe("invite flow", () => {
  it("admin invites → person sets own password → can sign in; link is single use", async () => {
    const admin = await asSession((await makeUser((await newTenant("D")).id)).id);
    const ali = await emp(admin.distributorId, "Ali", "salesperson");
    const inv = await inviteUser(admin, { email: "Ali@Example.com", role: "salesperson", salespersonId: ali.id });
    expect(inv.user.status).toBe("invited");
    expect(inv.user.distributorId).toBe(admin.distributorId);
    expect(inv.user.passwordHash).toBeNull();

    const [row] = await authDb.select().from(userTokens);
    expect(row.tokenHash).not.toBe(inv.token); // only the hash is kept

    await expect(login({ email: "ali@example.com", password: "anything goes" }, ctx)).rejects.toThrow("Invalid email/phone or password");

    const info = await peekToken(inv.token);
    expect(info).toMatchObject({ kind: "invite", name: "Ali", role: "salesperson" });

    const joined = await consumeToken(inv.token, "ali's own secret");
    expect(joined.status).toBe("active");
    expect((await login({ email: "ali@example.com", password: "ali's own secret" }, ctx)).id).toBe(joined.id);

    await expect(consumeToken(inv.token, "another password")).rejects.toThrow(/invalid or has expired/);
    expect(await peekToken(inv.token)).toBeNull();
  });

  it("expired, replaced and weak-password links are refused", async () => {
    const admin = await asSession((await makeUser((await newTenant("D")).id)).id);
    const rider = await emp(admin.distributorId, "Ali", "delivery");
    const inv = await inviteUser(admin, { email: "ali@example.com", role: "delivery", salespersonId: rider.id });
    await expect(consumeToken(inv.token, "short")).rejects.toThrow();

    const fresh = await newLink(admin, inv.user.id); // regenerating kills the old link
    expect(await peekToken(inv.token)).toBeNull();
    expect(await peekToken(fresh.token)).not.toBeNull();

    await authDb.update(userTokens).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await peekToken(fresh.token)).toBeNull();
  });

  it("reset link changes the password and signs the user out everywhere", async () => {
    const d = await newTenant("D");
    const admin = await asSession((await makeUser(d.id)).id);
    const staff = await makeUser(d.id, { role: "salesperson", email: "s@example.com" });
    const old = (await createSession(staff.id)).token;
    const link = await newLink(admin, staff.id);
    expect(link.kind).toBe("reset");
    await consumeToken(link.token, "brand new password");
    expect(await findSessionUser(old)).toBeNull();
    await expect(login({ email: "s@example.com", password: PW }, ctx)).rejects.toThrow();
    await expect(login({ email: "s@example.com", password: "brand new password" }, ctx)).resolves.toBeTruthy();
  });

  it("platform owner can make a reset link for a locked-out admin of another business, admins only", async () => {
    const own = await newTenant("Platform");
    const sup = await makeUser(own.id);
    const d = await newTenant("D");
    const admin = await makeUser(d.id, { email: "boss@example.com" });
    const rep = await makeUser(d.id, { role: "salesperson" });
    const link = await adminLink(sup.id, admin.id);
    expect(link.kind).toBe("reset");
    await consumeToken(link.token, "fresh boss password");
    await expect(login({ email: "boss@example.com", password: "fresh boss password" }, ctx)).resolves.toBeTruthy();
    await expect(adminLink(sup.id, rep.id)).rejects.toThrow(/Admin not found/);
    await authDb.update(users).set({ status: "disabled" }).where(eq(users.id, admin.id));
    await expect(adminLink(sup.id, admin.id)).rejects.toThrow(/switched off/);
  });

  it("changePassword needs the current password and signs out other sessions", async () => {
    const d = await newTenant("D");
    const u = await makeUser(d.id);
    const keep = await asSession(u.id);
    const other = (await createSession(u.id)).token;
    await expect(changePassword(u.id, "wrong wrong", "new password 1", keep.sessionId)).rejects.toThrow(/incorrect/);
    await changePassword(u.id, PW, "new password 1", keep.sessionId);
    expect(await findSessionUser(other)).toBeNull();
    expect(await findSessionUser((await tokenFor(u.id)))).not.toBeNull();
    await expect(login({ email: u.email, password: "new password 1" }, ctx)).resolves.toBeTruthy();
  });
});

describe("team management guards", () => {
  it("cannot touch another distributor's users", async () => {
    const a = await newTenant("A");
    const b = await newTenant("B");
    const adminA = await asSession((await makeUser(a.id)).id);
    const victim = await makeUser(b.id, { role: "salesperson" });
    await expect(setActive(adminA, victim.id, false)).rejects.toThrow(/not found/i);
    await expect(newLink(adminA, victim.id)).rejects.toThrow(/not found/i);
    await expect(updateUser(adminA, victim.id, { role: "admin", salespersonId: 1 })).rejects.toThrow(/not found/i);
    await expect(revokeInvite(adminA, victim.id)).rejects.toThrow(/not found/i);
    expect((await listTeam(adminA)).map((m) => m.id)).not.toContain(victim.id);
  });

  it("keeps at least one admin and never lets you lock yourself out", async () => {
    const d = await newTenant("D");
    const admin = await asSession((await makeUser(d.id)).id);
    await expect(setActive(admin, admin.id, false)).rejects.toThrow(/own login/);
    const meAsRider = await emp(d.id, "Me", "delivery");
    await expect(updateUser(admin, admin.id, { role: "delivery", salespersonId: meAsRider.id })).rejects.toThrow();

    const second = await makeUser(d.id, { email: "second@example.com" });
    const rep = await emp(d.id, "Second", "salesperson");
    await updateUser(admin, second.id, { role: "salesperson", salespersonId: rep.id }); // fine: another admin remains
    const rep2 = await emp(d.id, "Me as rep", "salesperson");
    await expect(updateUser(admin, admin.id, { role: "salesperson", salespersonId: rep2.id })).rejects.toThrow();
  });

  it("disabling signs the user out; pending invites can be removed, joined users cannot", async () => {
    const d = await newTenant("D");
    const admin = await asSession((await makeUser(d.id)).id);
    const staff = await makeUser(d.id, { role: "delivery", email: "d@example.com" });
    const tok = (await createSession(staff.id)).token;
    await setActive(admin, staff.id, false);
    expect(await findSessionUser(tok)).toBeNull();
    await expect(revokeInvite(admin, staff.id)).rejects.toThrow(/pending/);
    await setActive(admin, staff.id, true);

    const pend = await emp(d.id, "Pending", "salesperson");
    const inv = await inviteUser(admin, { email: "p@example.com", role: "salesperson", salespersonId: pend.id });
    await revokeInvite(admin, inv.user.id);
    expect(await peekToken(inv.token)).toBeNull();
    expect(await authDb.select().from(users).where(eq(users.email, "p@example.com"))).toHaveLength(0);
  });

  it("only links employees that belong to the same distributor", async () => {
    const a = await newTenant("A");
    const b = await newTenant("B");
    const adminA = await asSession((await makeUser(a.id)).id);
    const spB = await emp(b.id, "Bee", "salesperson");
    await expect(inviteUser(adminA, { email: "x@example.com", role: "salesperson", salespersonId: spB.id })).rejects.toThrow(/Unknown employee/);
    const spA = await emp(a.id, "Ay", "salesperson");
    const ok = await inviteUser(adminA, { email: "x@example.com", role: "salesperson", salespersonId: spA.id });
    expect(ok.user.salespersonId).toBe(spA.id);
    expect(ok.user.name).toBe("Ay"); // the login takes the employee's name
  });

  it("a login needs an employee of the same role, and one employee gets only one login", async () => {
    const d = await newTenant("D");
    const admin = await asSession((await makeUser(d.id)).id);
    const rider = await emp(d.id, "Rider", "delivery");
    await expect(inviteUser(admin, { email: "r@example.com", role: "salesperson", salespersonId: rider.id })).rejects.toThrow(/not a salesperson/);
    await expect(inviteUser(admin, { email: "r@example.com", role: "delivery" })).rejects.toThrow();
    await inviteUser(admin, { email: "r@example.com", role: "delivery", salespersonId: rider.id });
    await expect(inviteUser(admin, { email: "r2@example.com", role: "delivery", salespersonId: rider.id })).rejects.toThrow(/already has a login/);
    // Changing the employee's roles carries the login along; only the administrator role is kept to the Team page.
    await runAsTenant(d.id, () => saveSalesperson({ name: "Rider", roles: ["salesperson", "delivery"] }, rider.id));
    const [u] = await authDb.select().from(users).where(eq(users.email, "r@example.com"));
    expect(u.roles).toEqual(["salesperson", "delivery"]);
    expect(u.role).toBe("delivery");
    await expect(runAsTenant(d.id, () => saveSalesperson({ name: "Rider", roles: ["admin"] }, rider.id))).rejects.toThrow(/Team page/);
  });

  it("one login with salesperson + delivery: picks a role at sign-in and can switch", async () => {
    const d = await newTenant("D");
    const admin = await asSession((await makeUser(d.id)).id);
    const both = await emp(d.id, "Both", "salesperson");
    const saved = await runAsTenant(d.id, () => saveSalesperson({ name: "Both", roles: "delivery,salesperson" }, both.id));
    expect(saved.roles).toEqual(["salesperson", "delivery"]); // fixed order
    expect(normRoles(["delivery", "admin", "salesperson"])).toEqual(["admin"]); // an administrator has only that role
    // Either role finds the employee when making the login; the login gets both.
    const inv = await inviteUser(admin, { email: "both@example.com", role: "delivery", salespersonId: both.id });
    expect(inv.user.roles).toEqual(["salesperson", "delivery"]);
    await consumeToken(inv.token, PW);

    const u = await login({ email: "both@example.com", password: PW }, ctx);
    expect(loginRole(u)).toEqual({ choose: ["salesperson", "delivery"] });
    expect(loginRole(u, "delivery")).toEqual({ role: "delivery" });
    expect(loginRole(u, "admin")).toEqual({ choose: ["salesperson", "delivery"] });

    const { token } = await createSession(u.id, null, "delivery");
    const s = (await findSessionUser(token))!;
    expect(s.role).toBe("delivery");
    expect(s.roles).toEqual(["salesperson", "delivery"]);
    await setSessionRole(s.sessionId, "salesperson");
    expect((await findSessionUser(token))!.role).toBe("salesperson");

    // Listed both as a delivery man and as a salesperson.
    expect((await deliveryMen(d.id)).map((x) => x.id)).toContain(u.id);
    expect((await runAsTenant(d.id, () => formOptions())).salespersons.map((x) => x.id)).toContain(both.id);

    // Delivery role taken away: the session falls back to what is left.
    await runAsTenant(d.id, () => saveSalesperson({ name: "Both", roles: ["salesperson"] }, both.id));
    await setSessionRole(s.sessionId, "delivery");
    const after = (await findSessionUser(token))!;
    expect(after.role).toBe("salesperson");
    expect(after.roles).toEqual(["salesperson"]);
    expect(loginRole(after)).toEqual({ role: "salesperson" });
  });

  it("duplicate email is refused across distributors too (one email = one login)", async () => {
    const a = await newTenant("A");
    const b = await newTenant("B");
    await makeUser(b.id, { email: "taken@example.com" });
    const adminA = await asSession((await makeUser(a.id)).id);
    const x = await emp(a.id, "X", "delivery");
    await expect(inviteUser(adminA, { email: "taken@example.com", role: "delivery", salespersonId: x.id })).rejects.toThrow(/already exists/);
  });
});

describe("phone logins", () => {
  it("normalizes Pakistani and international numbers", () => {
    for (const p of ["0300-1234567", "0300 1234567", "+92 300 1234567", "923001234567", "00923001234567", "3001234567"]) {
      expect(normalizePhone(p)).toBe("+923001234567");
    }
    expect(normalizePhone("+971 50 123 4567")).toBe("+971501234567");
    for (const p of ["", "12345", "abc", "0300-12345", "ali@example.com"]) expect(normalizePhone(p)).toBeNull();
  });

  it("a rider without email is invited by phone and signs in with any way of writing it", async () => {
    const admin = await asSession((await makeUser((await newTenant("D")).id)).id);
    const rider = await emp(admin.distributorId, "Bilal", "delivery");
    await expect(inviteUser(admin, { role: "delivery", salespersonId: rider.id })).rejects.toThrow(/email or a phone/);
    await expect(inviteUser(admin, { role: "delivery", salespersonId: rider.id, email: "", phone: "12" })).rejects.toThrow(/valid phone/);
    const inv = await inviteUser(admin, { role: "delivery", salespersonId: rider.id, email: "", phone: "0300-1234567" });
    expect(inv.user).toMatchObject({ email: null, phone: "+923001234567" });
    expect(await peekToken(inv.token)).toMatchObject({ email: null, phone: "+923001234567" });

    await expect(consumeToken(inv.token, "03001234567")).rejects.toThrow(/must not be your email or phone/);
    await consumeToken(inv.token, "bilal rides fast");
    for (const id of ["03001234567", "+92 300 1234567", "923001234567"]) {
      expect((await login({ email: id, password: "bilal rides fast" }, ctx)).id).toBe(inv.user.id);
    }
    await expect(login({ email: "03001234567", password: "wrong password" }, ctx)).rejects.toThrow("Invalid email/phone or password");
    await expect(login({ email: "not a login", password: "bilal rides fast" }, ctx)).rejects.toThrow("Invalid email/phone or password");

    const s = await asSession(inv.user.id);
    expect(s.email).toBe("+923001234567");
    expect((await listTeam(admin)).find((m) => m.id === inv.user.id)).toMatchObject({ email: null, phone: "+923001234567" });
  });

  it("a login can have both, a phone is unique, and an admin can add or change them", async () => {
    const a = await newTenant("A");
    const adminA = await asSession((await makeUser(a.id)).id);
    const x = await emp(a.id, "X", "delivery");
    const y = await emp(a.id, "Y", "delivery");
    const inv = await inviteUser(adminA, { role: "delivery", salespersonId: x.id, email: "x@example.com", phone: "03011111111" });
    await consumeToken(inv.token, "x's own secret");
    expect((await login({ email: "x@example.com", password: "x's own secret" }, ctx)).id).toBe(inv.user.id);
    expect((await login({ email: "0301 1111111", password: "x's own secret" }, ctx)).id).toBe(inv.user.id);

    await expect(inviteUser(adminA, { role: "delivery", salespersonId: y.id, phone: "+923011111111" })).rejects.toThrow(/phone number already exists/);

    await updateUser(adminA, inv.user.id, { role: "delivery", salespersonId: x.id, email: "", phone: "03022222222" });
    await expect(login({ email: "x@example.com", password: "x's own secret" }, ctx)).rejects.toThrow();
    expect((await login({ email: "03022222222", password: "x's own secret" }, ctx)).id).toBe(inv.user.id);
    await expect(updateUser(adminA, inv.user.id, { role: "delivery", salespersonId: x.id, email: "", phone: "" })).rejects.toThrow(/email or a phone/);
  });
});

describe("Team page: a person and their login together", () => {
  it("adds a rider who signs in with their phone, and lists people with and without logins", async () => {
    const d = await newTenant("D");
    const admin = await asSession((await makeUser(d.id, { name: "Owner" })).id);
    const r = await savePerson(admin, { name: "Bilal", phone: "0300-1234567", roles: ["delivery"], canSignIn: true, email: "" });
    expect(r.link?.token).toBeTruthy();
    expect(r.link?.phone).toBe("+923001234567");
    await savePerson(admin, { name: "Kamran", phone: "", roles: ["salesperson"], canSignIn: false });

    await consumeToken(r.link!.token, "bilal rides fast");
    expect((await login({ email: "03001234567", password: "bilal rides fast" }, ctx)).id).toBe(r.userId);

    const people = await listPeople(admin);
    expect(people.map((p) => p.name)).toEqual(["Bilal", "Kamran", "Owner"]);
    expect(people.find((p) => p.name === "Bilal")).toMatchObject({ roles: ["delivery"], login: { status: "active", phone: "+923001234567" } });
    expect(people.find((p) => p.name === "Kamran")).toMatchObject({ login: null, userId: null });
    // The first admin has a login but no employee row yet.
    expect(people.find((p) => p.name === "Owner")).toMatchObject({ employeeId: null, roles: ["admin"], login: { status: "active" } });
  });

  it("editing gives a login, changes roles and areas, turns sign-in off and on", async () => {
    const d = await newTenant("D");
    const admin = await asSession((await makeUser(d.id)).id);
    const [city] = await runAsTenant(d.id, () => db.execute<{ id: number }>(sql`INSERT INTO territories (name) VALUES ('Rawalpindi') RETURNING id`)).then((x) => x.rows);
    const add = await savePerson(admin, { name: "Kamran", phone: "", roles: ["salesperson"], territoryIds: [city.id], canSignIn: false });
    await expect(savePerson(admin, { employeeId: add.employeeId, name: "Kamran", phone: "", roles: ["salesperson"], canSignIn: true, email: "" })).rejects.toThrow(/email or a phone/);

    const give = await savePerson(admin, { employeeId: add.employeeId, name: "Kamran", phone: "0301 2222222", roles: ["salesperson", "delivery"], territoryIds: [city.id], canSignIn: true, email: "k@example.com" });
    expect(give.link).toBeTruthy();
    let [k] = (await listPeople(admin)).filter((p) => p.name === "Kamran");
    expect(k).toMatchObject({ roles: ["salesperson", "delivery"], territoryIds: [city.id], login: { status: "invited", email: "k@example.com", phone: "+923012222222" } });

    // Off before they joined: the invite is removed; after joining: disabled and signed out.
    await savePerson(admin, { employeeId: add.employeeId, userId: give.userId, name: "Kamran", phone: "0301 2222222", roles: ["salesperson"], canSignIn: false });
    [k] = (await listPeople(admin)).filter((p) => p.name === "Kamran");
    expect(k.login).toBeNull();
    const again = await savePerson(admin, { employeeId: add.employeeId, name: "Kamran", phone: "0301 2222222", roles: ["salesperson"], canSignIn: true });
    await consumeToken(again.link!.token, "kamran's secret");
    const sess = (await createSession(again.userId!)).token;
    await savePerson(admin, { employeeId: add.employeeId, userId: again.userId, name: "Kamran", phone: "0301 2222222", roles: ["salesperson"], canSignIn: false });
    expect(await findSessionUser(sess)).toBeNull();
    [k] = (await listPeople(admin)).filter((p) => p.name === "Kamran");
    expect(k.login?.status).toBe("disabled");
    await savePerson(admin, { employeeId: add.employeeId, userId: again.userId, name: "Kamran", phone: "0301 2222222", roles: ["salesperson"], canSignIn: true });
    expect((await login({ email: "03012222222", password: "kamran's secret" }, ctx)).id).toBe(again.userId);
  });

  it("deletes a person with a login and their deliveries, but not yourself", async () => {
    const d = await newTenant("D");
    const admin = await asSession((await makeUser(d.id)).id);
    const rep = await savePerson(admin, { name: "Zain", phone: "", roles: ["salesperson"], canSignIn: true, email: "zain@example.com" });
    await consumeToken(rep.link!.token, "zain's own secret");
    const sess = (await createSession(rep.userId!)).token;
    await deletePerson(admin, { employeeId: rep.employeeId, userId: rep.userId });
    expect((await listPeople(admin)).some((p) => p.name === "Zain")).toBe(false);
    expect(await findSessionUser(sess)).toBeNull();
    await expect(login({ email: "zain@example.com", password: "zain's own secret" }, ctx)).rejects.toThrow();

    await expect(deletePerson(admin, { userId: admin.id })).rejects.toThrow(/yourself/);

    const rider = await savePerson(admin, { name: "Bilal", phone: "0300 7777777", roles: ["delivery"], canSignIn: true, email: "" });
    await runAsTenant(d.id, async () => {
      const c = await db.execute<{ id: number }>(sql`INSERT INTO customers (name) VALUES ('Shop') RETURNING id`);
      const w = await db.execute<{ id: number }>(sql`INSERT INTO warehouses (name) VALUES ('Main') RETURNING id`);
      await db.execute(sql`INSERT INTO deliveries (kind, customer_id, warehouse_id, assigned_to) VALUES ('order', ${c.rows[0].id}, ${w.rows[0].id}, ${rider.userId})`);
    });
    await deletePerson(admin, { employeeId: rider.employeeId, userId: rider.userId });
    expect((await listPeople(admin)).some((p) => p.name === "Bilal")).toBe(false);
    const left = await runAsTenant(d.id, () => db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM deliveries`));
    expect(left.rows[0].n).toBe(0);
  });

  it("keeps the admin rules and refuses a phone that is taken", async () => {
    const d = await newTenant("D");
    const admin = await asSession((await makeUser(d.id, { name: "Owner" })).id);
    await expect(savePerson(admin, { userId: admin.id, name: "Owner", roles: ["salesperson"], canSignIn: true, email: admin.email })).rejects.toThrow(/own admin role/);
    await expect(savePerson(admin, { userId: admin.id, name: "Owner", roles: ["admin"], canSignIn: false })).rejects.toThrow(/own login/);
    // Editing the owner's row creates their employee and keeps the login.
    const own = await savePerson(admin, { userId: admin.id, name: "Owner", phone: "0333 5555555", roles: ["admin"], canSignIn: true, email: admin.email });
    expect(own.employeeId).toBeTruthy();
    expect((await listPeople(admin)).filter((p) => p.name === "Owner")).toHaveLength(1);

    await expect(savePerson(admin, { name: "Copy", phone: "+92 333 5555555", roles: ["delivery"], canSignIn: true })).rejects.toThrow(/phone number already exists/);
    expect((await listPeople(admin)).some((p) => p.name === "Copy")).toBe(false);
  });
});

describe("owner role", () => {
  it("stands alone, is limited to one per business, and can't change anything", async () => {
    expect(normRoles(["salesperson", "owner"])).toEqual(["owner"]);
    expect(normRoles(["owner", "admin"])).toEqual(["admin"]);

    const d = await newTenant("D");
    const admin = await asSession((await makeUser(d.id, { name: "Boss" })).id);
    const first = await savePerson(admin, { name: "Haji Sahib", phone: "", roles: ["owner"], canSignIn: true, email: "owner@example.com" });
    expect(first.userId).toBeTruthy();
    await expect(savePerson(admin, { name: "Second", phone: "", roles: ["owner"], canSignIn: true, email: "owner2@example.com" })).rejects.toThrow(/only one owner/);

    // A disabled owner frees the seat; bringing them back while another owner exists is refused.
    await setActive(admin, first.userId!, false);
    const second = await savePerson(admin, { name: "Second", phone: "", roles: ["owner"], canSignIn: true, email: "owner2@example.com" });
    await expect(setActive(admin, first.userId!, true)).rejects.toThrow(/only one owner/);
    // The database enforces it too.
    await expect(authDb.update(users).set({ status: "active" }).where(eq(users.id, first.userId!))).rejects.toThrow();

    // Another business has its own owner.
    const e = await newTenant("E");
    const adminE = await asSession((await makeUser(e.id, { name: "Boss E" })).id);
    await savePerson(adminE, { name: "Owner E", phone: "", roles: ["owner"], canSignIn: true, email: "owner-e@example.com" });

    await authDb.update(users).set({ status: "active", passwordHash: await hashPassword(PW) }).where(eq(users.id, second.userId!));
    jar.token = await tokenFor(second.userId!);
    expect(await saveMasterAction("items", { code: "X", name: "X" })).toEqual({ ok: false, error: "You are not allowed to do that" });
    await expect(authorize("admin")).rejects.toMatchObject({ status: 403 });
    expect((await authorize("owner")).role).toBe("owner");
  });
});

describe("authorization of server actions", () => {
  it("signed-out callers are refused", async () => {
    jar.token = undefined;
    expect(await saveMasterAction("items", { code: "X", name: "X" })).toEqual({ ok: false, error: "Please sign in" });
    expect(await createDocAction("receipt", {}, false)).toEqual({ ok: false, error: "Please sign in" });
    await expect(authorize("admin")).rejects.toBeInstanceOf(AuthError);
  });

  it("salesperson and delivery logins are refused (their screens don't exist yet)", async () => {
    const d = await newTenant("D");
    for (const role of ["salesperson", "delivery"] as const) {
      const u = await makeUser(d.id, { role });
      jar.token = await tokenFor(u.id);
      expect(await saveMasterAction("items", { code: "X", name: "X" })).toEqual({ ok: false, error: "You are not allowed to do that" });
      await expect(authorize("admin")).rejects.toMatchObject({ status: 403 });
    }
  });

  it("an invalid cookie is the same as signed out", async () => {
    jar.token = "forged-token";
    expect(await saveMasterAction("items", { code: "X", name: "X" })).toEqual({ ok: false, error: "Please sign in" });
  });
});

describe("tenant isolation (row-level security)", () => {
  it("each distributor sees only its own rows; same codes and doc numbers can repeat", async () => {
    const a = await newTenant("A");
    const b = await newTenant("B");
    const itemA = await runAsTenant(a.id, () => saveItem({ code: "TEA", name: "Tea A" }));
    const itemB = await runAsTenant(b.id, () => saveItem({ code: "TEA", name: "Tea B" })); // same code: fine per tenant
    expect(itemA.id).not.toBe(itemB.id);

    const seenByA = await runAsTenant(a.id, () => db.select().from(items));
    const seenByB = await runAsTenant(b.id, () => db.select().from(items));
    expect(seenByA.map((i) => i.name)).toEqual(["Tea A"]);
    expect(seenByB.map((i) => i.name)).toEqual(["Tea B"]);

    // guessing the other tenant's id gets nothing, and cannot modify it
    expect(await runAsTenant(a.id, () => db.select().from(items).where(eq(items.id, itemB.id)))).toHaveLength(0);
    const upd = await runAsTenant(a.id, () => db.update(items).set({ name: "hacked" }).where(eq(items.id, itemB.id)).returning());
    expect(upd).toHaveLength(0);
    const del = await runAsTenant(a.id, () => db.delete(items).where(eq(items.id, itemB.id)).returning());
    expect(del).toHaveLength(0);
    expect((await runAsTenant(b.id, () => db.select().from(items)))[0].name).toBe("Tea B");

    // duplicates inside one tenant are still rejected
    await expect(runAsTenant(a.id, () => saveItem({ code: "TEA", name: "again" }))).rejects.toThrow();
  });

  it("document numbers count separately per distributor", async () => {
    const { nextNo } = await import("@/server/numbering");
    const a = await newTenant("A");
    const b = await newTenant("B");
    const num = (t: number) => runAsTenant(t, () => db.transaction((tx) => nextNo(tx, "SI", "2026-11-01")));
    expect(await num(a.id)).toBe("SI-2026-00001");
    expect(await num(a.id)).toBe("SI-2026-00002");
    expect(await num(b.id)).toBe("SI-2026-00001");
  });

  it("no tenant → nothing visible and nothing writable (fails closed)", async () => {
    const a = await newTenant("A");
    await runAsTenant(a.id, () => saveItem({ code: "T", name: "T" }));
    setTenantOverride(null);
    expect(await db.select().from(items)).toHaveLength(0);
    await expect(db.insert(items).values({ code: "Z", name: "Z" })).rejects.toThrow();
  });

  it("a row cannot be written into another tenant's id (WITH CHECK)", async () => {
    const a = await newTenant("A");
    const b = await newTenant("B");
    await expect(
      runAsTenant(a.id, () => db.insert(salespersons).values({ name: "Sneaky", distributorId: b.id })),
    ).rejects.toThrow();
  });

  it("the web request's tenant comes from the session cookie", async () => {
    const a = await newTenant("A");
    const b = await newTenant("B");
    await runAsTenant(a.id, () => saveItem({ code: "A1", name: "A item" }));
    await runAsTenant(b.id, () => saveItem({ code: "B1", name: "B item" }));
    setTenantOverride(null); // no override: resolve from the cookie like a real request
    const userA = await makeUser(a.id);
    jar.token = await tokenFor(userA.id);
    expect((await db.select().from(items)).map((i) => i.code)).toEqual(["A1"]);
    const userB = await makeUser(b.id);
    jar.token = await tokenFor(userB.id);
    expect((await db.select().from(items)).map((i) => i.code)).toEqual(["B1"]);
  });

  it("the app role cannot bypass row-level security", async () => {
    const r = await authDb.execute<{ bad: boolean }>(sql`SELECT (rolsuper OR rolbypassrls) AS bad FROM pg_roles WHERE rolname = current_user`);
    expect(r.rows[0].bad).toBe(false);
  });

  it("every table is either tenant-scoped with a policy or on the explicit allow-list", async () => {
    const GLOBAL = new Set(["distributors", "users", "sessions", "user_tokens", "rate_limits", "subscription_payments"]);
    const r = await authDb.execute<{ t: string; has_col: boolean; rls: boolean; forced: boolean; policies: number }>(sql`
      SELECT c.relname AS t,
        EXISTS (SELECT 1 FROM information_schema.columns k WHERE k.table_name = c.relname AND k.table_schema = 'public' AND k.column_name = 'distributor_id') AS has_col,
        c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
        (SELECT count(*)::int FROM pg_policies p WHERE p.tablename = c.relname) AS policies
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname NOT LIKE '\\_\\_drizzle%'`);
    const problems = r.rows.filter((x) => !GLOBAL.has(x.t) && !(x.has_col && x.rls && x.forced && x.policies > 0)).map((x) => x.t);
    // A new table must get a distributor_id + RLS policy (see migration 0006), or be listed in GLOBAL on purpose.
    expect(problems).toEqual([]);
  });
});
