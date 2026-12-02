export type Role = "admin" | "salesperson" | "delivery";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Administrator",
  salesperson: "Salesperson",
  delivery: "Delivery rider",
};

/** Pages reachable without signing in. Everything else needs a session. */
export const PUBLIC_PATHS = ["/login", "/signup", "/accept"] as const;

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
