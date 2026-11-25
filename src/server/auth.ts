import "server-only";
import type { UserRole } from "@/db/schema";
import { getCurrentUser } from "./auth/dal";

export { ROLE_LABEL } from "@/lib/roles";

export type CurrentUser = { name: string; role: UserRole };

/** Who is using the app right now (from the session cookie), or null when signed out. */
export async function currentUser(): Promise<CurrentUser | null> {
  const u = await getCurrentUser();
  return u ? { name: u.name, role: u.role } : null;
}
