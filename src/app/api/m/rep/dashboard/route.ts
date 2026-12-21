import { mobile } from "@/server/mobile-api";
import { repDashboard, repId } from "@/server/rep";

/** GET /api/m/rep/dashboard → today's and this month's numbers, overdue bills, recent orders. */
export const GET = () => mobile(["salesperson"], (me) => repDashboard(repId(me)));
