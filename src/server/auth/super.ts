import "server-only";
import { redirect } from "next/navigation";
import type { SessionUser } from "./session";
import { requireAdmin } from "./dal";

/** The platform owner: an admin whose email is listed in SUPER_ADMIN_EMAILS. */
export function isSuperAdmin(user: Pick<SessionUser, "email" | "role">, env: Record<string, string | undefined> = process.env): boolean {
  if (user.role !== "admin") return false;
  const list = (env.SUPER_ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes(user.email.toLowerCase());
}

export async function requireSuperAdmin(): Promise<SessionUser> {
  const user = await requireAdmin();
  if (!isSuperAdmin(user)) redirect("/");
  return user;
}
