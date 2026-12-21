import { body, mobile } from "@/server/mobile-api";
import { savePushToken } from "@/server/push";
import { DomainError } from "@/server/util";

/** POST /api/m/push-token { token } → this phone gets notifications (null to stop). */
export const POST = (req: Request) =>
  mobile(["salesperson", "delivery"], async (me) => {
    const { token } = await body(req);
    if (token !== null && typeof token !== "string") throw new DomainError("Missing push token");
    await savePushToken(me.sessionId, token).catch(() => {
      throw new DomainError("Not a valid push token");
    });
    return { ok: true };
  });
