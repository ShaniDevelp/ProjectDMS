import { body, mobile } from "@/server/mobile-api";
import { markMineRead, myNotifications } from "@/server/notify";

/** GET /api/m/notifications → my latest notifications; POST { ids? } marks them read. */
export const GET = () => mobile(["salesperson", "delivery"], (me) => myNotifications(me.id, 30));

export const POST = (req: Request) =>
  mobile(["salesperson", "delivery"], async (me) => {
    const { ids } = await body(req);
    await markMineRead(me.id, Array.isArray(ids) ? ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : undefined);
    return { ok: true };
  });
