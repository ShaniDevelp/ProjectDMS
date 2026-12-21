import { startRoute } from "@/server/delivery";
import { body, mobile } from "@/server/mobile-api";

/** POST /api/m/delivery/start { stopId? } → leave with one stop, or all of them. */
export const POST = (req: Request) =>
  mobile(["delivery"], async (me) => {
    const { stopId } = await body(req);
    const started = await startRoute(me, Number(stopId) || undefined);
    return { started };
  });
