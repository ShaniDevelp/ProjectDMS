import { mobile } from "@/server/mobile-api";
import { assertDriver, myStops } from "@/server/delivery";

/** GET /api/m/delivery/stops → my open stops, what I finished today, money totals. */
export const GET = () =>
  mobile(["delivery"], async (me) => {
    assertDriver(me);
    return myStops(me.id);
  });
