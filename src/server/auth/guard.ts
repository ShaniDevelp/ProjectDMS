import "server-only";
import { NextResponse } from "next/server";
import type { UserRole } from "@/db/schema";
import { AuthError, authorize } from "./dal";

/**
 * For route handlers: `const no = await denied("admin"); if (no) return no;`
 * Returns a 401/403 response when the caller may not proceed, otherwise null.
 */
export async function denied(...roles: UserRole[]): Promise<NextResponse | null> {
  try {
    await authorize(...roles);
    return null;
  } catch (e) {
    if (e instanceof AuthError) return NextResponse.json({ error: e.message }, { status: e.status, headers: { "Cache-Control": "no-store" } });
    throw e;
  }
}
