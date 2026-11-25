import "server-only";
import { getCurrentUser } from "./dal";

/** Called by src/db when a connection is checked out during a web request. */
export async function requestTenantId(): Promise<number | null> {
  return (await getCurrentUser())?.distributorId ?? null;
}
