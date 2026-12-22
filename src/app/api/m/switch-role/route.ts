import { setSessionRole } from "@/server/auth/session";
import { body, mobile } from "@/server/mobile-api";
import { DomainError } from "@/server/util";
import type { UserRole } from "@/db/schema";

const APP_ROLES: UserRole[] = ["salesperson", "delivery"];

/** POST /api/m/switch-role { role } → this session now uses the other app role (salesperson ↔ delivery). */
export const POST = (req: Request) =>
  mobile(APP_ROLES, async (me) => {
    const { role } = (await body(req)) as { role?: string };
    const to = APP_ROLES.find((r) => r === role);
    if (!to || !(me.roles as string[]).includes(to)) throw new DomainError("You don't have that role");
    await setSessionRole(me.sessionId, to);
    return { role: to };
  });
