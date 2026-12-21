import { completeDelivery } from "@/server/delivery";
import { body, idOf, mobile } from "@/server/mobile-api";

/** POST /api/m/delivery/stops/7/complete { lines: [{ lineId, qty, reason? }], paid, method, reference?, note? } */
export const POST = (req: Request, ctx: RouteContext<"/api/m/delivery/stops/[id]/complete">) =>
  mobile(["delivery"], async (me) => {
    await completeDelivery(me, idOf((await ctx.params).id), await body(req));
    return { ok: true };
  });
