"use server";

import { ZodError } from "zod";
import { authorize, AuthError, clientIp, userAgent } from "@/server/auth/dal";
import { endSession, startSession } from "@/server/auth/cookie";
import { changePassword, consumeToken, login, peekToken, signUp } from "@/server/auth/service";
import { DomainError } from "@/server/util";

export type AuthResult = { ok: true } | { ok: false; error: string };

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

export async function loginAction(input: unknown): Promise<AuthResult> {
  try {
    const c = await ctx();
    const user = await login(input, c);
    await startSession(user.id, c.userAgent);
    return { ok: true };
  } catch (e) {
    return fail(e);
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
    const me = await authorize("admin", "salesperson", "delivery");
    await changePassword(me.id, String(current), String(next), me.sessionId);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
