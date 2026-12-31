import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { UserRole } from "@/db/schema";
import { mayUseApp, subscriptionOf } from "@/lib/billing";
import { findSessionUser, SESSION_COOKIE, type SessionUser } from "./session";

/** Thrown by `authorize`. Actions turn it into an error message, route handlers into 401/403. */
export class AuthError extends Error {
  constructor(
    public status: 401 | 403,
    message = status === 401 ? "Please sign in" : "You are not allowed to do that",
  ) {
    super(message);
    this.name = "AuthError";
  }
}

/** The signed-in user of this request (cached per request), or null. */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  let token: string | undefined;
  try {
    token = (await cookies()).get(SESSION_COOKIE)?.value;
    // The mobile app sends the same session token as a bearer token instead of a cookie.
    if (!token) token = (await headers()).get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  } catch {
    return null; // not inside a web request (scripts, tests)
  }
  return token ? findSessionUser(token) : null;
});

/**
 * What each role may do. Only the admin workflows exist so far; salesperson and delivery logins can
 * sign in but see a "not available yet" page until their screens are built (deny by default).
 */
const ACCESS: Record<UserRole, { app: boolean }> = {
  admin: { app: true },
  salesperson: { app: false },
  delivery: { app: false },
  owner: { app: false },
};
export const canUseApp = (role: UserRole) => ACCESS[role].app;

/** Salespeople get their own small app under /rep (own orders, own shops, own numbers). */
export const isRep = (role: UserRole) => role === "salesperson";

/** Delivery men get their own small app under /delivery. */
export const isDriver = (role: UserRole) => role === "delivery";

/** The business owner: read-only screens under /owner, one per business. */
export const isOwner = (role: UserRole) => role === "owner";

/** For pages/layouts: redirect to the login page when nobody is signed in. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** For /rep pages: a signed-in salesperson, else back to the right place. */
export async function requireRep(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isRep(user.role)) redirect("/");
  return user;
}

/** For admin-only pages that live outside the admin layout checks: anyone else goes home. */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  return user;
}

/** For /owner pages: the signed-in owner, else back to the right place. */
export async function requireOwner(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isOwner(user.role)) redirect("/");
  return user;
}

/** For /delivery pages: a signed-in delivery man, else back to the right place. */
export async function requireDriver(): Promise<SessionUser> {
  const user = await requireUser();
  if (!isDriver(user.role)) redirect("/");
  return user;
}

/**
 * For server actions and route handlers: the signed-in user, who must have one of `roles`.
 * Server actions are public HTTP endpoints, so every one must start with this.
 */
export async function authorize(...roles: UserRole[]): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthError(401);
  if (!roles.includes(user.role)) throw new AuthError(403);
  if (!mayUseApp(subscriptionOf({ trialEndsAt: user.trialEndsAt, paidUntil: user.paidUntil }))) throw new AuthError(403, "Your subscription has ended. Please subscribe to continue.");
  return user;
}

/** Client address for throttling. Only trustworthy behind a proxy that sets x-forwarded-for. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export async function userAgent(): Promise<string | null> {
  return (await headers()).get("user-agent");
}
