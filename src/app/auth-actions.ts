"use server";

import { ZodError } from "zod";
import { authorize, AuthError, clientIp, userAgent } from "@/server/auth/dal";
import { endSession, startSession } from "@/server/auth/cookie";
import { changePassword, consumeToken, login, loginRole, peekToken, signUp } from "@/server/auth/service";
import { setSessionRole } from "@/server/auth/session";
import { roleHome, type Role } from "@/lib/roles";
import { DomainError } from "@/server/util";

export type AuthResult = { ok: true } | { ok: false; error: string };
/** `choose`: right password, but the login has several roles; ask which one and send again with `role`. */
export type LoginResult = { ok: true; home: string } | { ok: false; error: string } | { ok: false; error?: undefined; choose: Role[] };

function fail(e: unknown): AuthResult {
  if (e instanceof DomainError || e instanceof AuthError) return { ok: false, error: e.message };
  if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? "Check the form" };
  console.error(e);
  return { ok: false, error: "Something went wrong. Please try again." };
}

const ctx = async () => ({ ip: await clientIp(), userAgent: await userAgent() });

export async function signUpAction(input: unknown): Promise<AuthResult> {
  try {
    const c = await ctx();
    const user = await signUp(input, c);
    await startSession(user.id, c.userAgent);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function loginAction(input: unknown): Promise<LoginResult> {
  try {
    const c = await ctx();
    const user = await login(input, c);
    const pick = loginRole(user, (input as { role?: string } | null)?.role);
    if ("choose" in pick) return { ok: false, choose: pick.choose };
    await startSession(user.id, c.userAgent, pick.role);
    return { ok: true, home: roleHome(pick.role) };
  } catch (e) {
    return fail(e) as LoginResult;
  }
}

/** Switch this session to another of the user's roles. */
export async function switchRoleAction(role: string): Promise<LoginResult> {
  try {
    const me = await authorize("admin", "salesperson", "delivery", "owner");
    if (!(me.roles as string[]).includes(role)) return { ok: false, error: "You don't have that role" };
    await setSessionRole(me.sessionId, role as Role);
    return { ok: true, home: roleHome(role as Role) };
  } catch (e) {
    return fail(e) as LoginResult;
  }
}

export async function logoutAction(): Promise<AuthResult> {
  try {
    await endSession();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Set a password from an invite / reset link, and sign in. */
export async function acceptLinkAction(token: string, password: string): Promise<AuthResult> {
  try {
    const user = await consumeToken(String(token), String(password));
    await startSession(user.id, await userAgent());
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function checkLinkAction(token: string) {
  return (await peekToken(String(token))) !== null;
}

export async function changePasswordAction(current: string, next: string): Promise<AuthResult> {
  try {
    const me = await authorize("admin", "salesperson", "delivery", "owner");
    await changePassword(me.id, String(current), String(next), me.sessionId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
