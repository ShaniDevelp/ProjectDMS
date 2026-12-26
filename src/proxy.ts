import { NextResponse, type NextRequest } from "next/server";
import { isPublicPath } from "@/lib/roles";

const SESSION_COOKIE = "dms_session";

/**
 * Optimistic gate only: no session cookie → go to /login. The cookie's validity is checked against the
 * database by the layout, every server action and every route handler (src/server/auth/dal.ts), and
 * Postgres row-level security keeps tenants apart even if one of those is missed.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const headers = new Headers(req.headers);
  // The root layout reads this to decide between the app shell and the bare public pages.
  headers.set("x-pathname", pathname + search);

  // Visitors without a session see the landing page at the root; signed-in users keep their dashboard.
  if (pathname === "/" && !req.cookies.has(SESSION_COOKIE)) {
    headers.set("x-pathname", "/welcome");
    return NextResponse.rewrite(new URL("/welcome", req.url), { request: { headers } });
  }

  // Mobile app API: bearer token, checked by each route handler.
  const mobileApi = pathname === "/api/m" || pathname.startsWith("/api/m/");
  if (!mobileApi && !isPublicPath(pathname) && !req.cookies.has(SESSION_COOKIE)) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Skip Next internals and static files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico|apk)$).*)"],
};
