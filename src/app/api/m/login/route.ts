import { clientIp, userAgent } from "@/server/auth/dal";
import { login } from "@/server/auth/service";
import { createSession } from "@/server/auth/session";
import { body, errorJson, json } from "@/server/mobile-api";
import { DomainError } from "@/server/util";
import type { UserRole } from "@/db/schema";

const APP_ROLES: UserRole[] = ["salesperson", "delivery"];

/**
 * POST /api/m/login { email, password, role? } → { token, role } for the mobile app (salesperson / delivery).
 * A login with both app roles gets { choose: [...] } and sends again with `role`.
 */
export async function POST(req: Request) {
  try {
    const input = await body(req);
    const user = await login(input, { ip: await clientIp(), userAgent: await userAgent() });
    const roles = (user.roles?.length ? user.roles : [user.role]).filter((r) => APP_ROLES.includes(r));
    if (!roles.length) throw new DomainError("This app is for salespeople and delivery men. Use the website to sign in.");
    const wanted = roles.find((r) => r === input.role);
    if (roles.length > 1 && !wanted) return json({ choose: roles });
    const role = wanted ?? roles[0];
    const { token, expiresAt } = await createSession(user.id, `Bayyan app · ${(await userAgent()) ?? ""}`, role);
    return json({ token, role, expiresAt: expiresAt.toISOString() });
  } catch (e) {
    return errorJson(e);
  }
}
