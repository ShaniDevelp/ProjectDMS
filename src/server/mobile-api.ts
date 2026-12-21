import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { runAsTenant } from "@/db";
import type { UserRole } from "@/db/schema";
import { toError } from "./action-result";
import { AuthError, authorize } from "./auth/dal";
import type { SessionUser } from "./auth/session";
import { DomainError } from "./util";

/**
 * Route handlers for the mobile app (/api/m/...). The app signs in with the same session token as the web,
 * sent as `Authorization: Bearer <token>`; every handler checks the role here before doing anything.
 */

const NO_STORE = { "Cache-Control": "no-store" };

export class NotFound extends Error {}

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: NO_STORE });

/** Turn anything thrown into a JSON error the app can show. */
export function errorJson(e: unknown) {
  if (e instanceof AuthError) return json({ error: e.message }, e.status);
  if (e instanceof NotFound) return json({ error: e.message || "Not found" }, 404);
  const r = toError(e);
  const known = e instanceof DomainError || e instanceof ZodError;
  return json({ error: r.ok ? "Something went wrong" : r.error }, known ? 400 : 500);
}

/** Run `fn` for a signed-in user with one of `roles`; its result is sent back as JSON. */
export async function mobile<T>(roles: UserRole[], fn: (me: SessionUser) => Promise<T>) {
  try {
    const me = await authorize(...roles);
    // Run as the user's business explicitly (row-level security), rather than relying on request headers deep inside the pool.
    return json((await runAsTenant(me.distributorId, () => fn(me))) ?? { ok: true });
  } catch (e) {
    return errorJson(e);
  }
}

/** The request body as JSON ({} when empty or not JSON). */
export const body = async (req: Request): Promise<Record<string, unknown>> => {
  const v = await req.json().catch(() => ({}));
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
};

/** Route id → positive integer, else 404. */
export function idOf(raw: string) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new NotFound();
  return id;
}
