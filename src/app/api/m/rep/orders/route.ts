import { body, mobile } from "@/server/mobile-api";
import { createRepOrder, repId, repOrders } from "@/server/rep";

/** GET /api/m/rep/orders → my orders (newest first). */
export const GET = () => mobile(["salesperson"], (me) => repOrders(repId(me)));

/** POST /api/m/rep/orders { customerId, location, lines: [{ itemId, qty, discPct?, bonusQty? }], remarks? } → { id, no } */
export const POST = (req: Request) => mobile(["salesperson"], async (me) => createRepOrder(me, await body(req)));
