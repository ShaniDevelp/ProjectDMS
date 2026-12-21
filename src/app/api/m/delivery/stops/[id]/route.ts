import { assertDriver, myStop } from "@/server/delivery";
import { idOf, mobile, NotFound } from "@/server/mobile-api";

/** GET /api/m/delivery/stops/7 → one of my stops with its items. */
export const GET = (_req: Request, ctx: RouteContext<"/api/m/delivery/stops/[id]">) =>
  mobile(["delivery"], async (me) => {
    assertDriver(me);
    const stop = await myStop(me.id, idOf((await ctx.params).id));
    if (!stop) throw new NotFound("Stop not found");
    return stop;
  });
