export type Role = "admin" | "salesperson" | "delivery" | "owner";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Administrator",
  salesperson: "Salesperson",
  delivery: "Delivery rider",
  owner: "Owner",
};

/** Pages reachable without signing in. Everything else needs a session. */
export const PUBLIC_PATHS = ["/login", "/signup", "/accept", "/download", "/welcome"] as const;

export const isPublicPath = (path: string) => PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

/** Only same-site relative paths are allowed as a post-login destination (no open redirects). */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (isPublicPath(next.split("?")[0])) return "/";
  return next;
}

/** Where a salesperson may go. Everything else sends them back to their home screen. */
export const REP_HOME = "/rep";
export const repMayVisit = (path: string) =>
  path === REP_HOME || path.startsWith(`${REP_HOME}/`) || path === "/account" || path.startsWith("/account/");

/** The delivery man's own screens. */
export const DELIVERY_HOME = "/delivery";
export const deliveryMayVisit = (path: string) =>
  path === DELIVERY_HOME || path.startsWith(`${DELIVERY_HOME}/`) || path === "/account" || path.startsWith("/account/");

/** The owner's read-only screens. */
export const OWNER_HOME = "/owner";
export const ownerMayVisit = (path: string) =>
  path === OWNER_HOME || path.startsWith(`${OWNER_HOME}/`) || path === "/account" || path.startsWith("/account/");

const ORDER: Role[] = ["admin", "owner", "salesperson", "delivery"];

/**
 * A clean role list: known roles only, no repeats, fixed order. An administrator has only that role;
 * salesperson and delivery can be combined. The owner role also stands alone.
 */
export function normRoles(list: readonly string[]): Role[] {
  const set = new Set(list.filter((r): r is Role => (ORDER as string[]).includes(r)));
  if (set.has("admin")) return ["admin"];
  if (set.has("owner")) return ["owner"];
  return ORDER.filter((r) => set.has(r));
}

/** Home screen of each role. */
export const roleHome = (role: Role) => (role === "salesperson" ? REP_HOME : role === "delivery" ? DELIVERY_HOME : role === "owner" ? OWNER_HOME : "/");
