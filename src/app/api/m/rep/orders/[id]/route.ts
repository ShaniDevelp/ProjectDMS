import { idOf, mobile, NotFound } from "@/server/mobile-api";
import { repId, repOrder } from "@/server/rep";

/** GET /api/m/rep/orders/12 → one of my orders with its lines and bills. */
export const GET = (_req: Request, ctx: RouteContext<"/api/m/rep/orders/[id]">) =>
  mobile(["salesperson"], async (me) => {
    const order = await repOrder(repId(me), idOf((await ctx.params).id));
    if (!order) throw new NotFound("Order not found");
    return order;
  });
