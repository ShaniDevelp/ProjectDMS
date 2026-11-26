import { NextResponse } from "next/server";
import { denied } from "@/server/auth/guard";
import { getCurrentUser } from "@/server/auth/dal";
import { latestActivity } from "@/server/activity";
import { raiseCashAlerts } from "@/server/cash-check";

/** GET /api/notifications → { unread, items: latest 5 } for the bell. Also raises late-cash alerts (cheap, idempotent). */
export async function GET() {
  const no = await denied("admin");
  if (no) return no;
  const user = await getCurrentUser();
  if (user) await raiseCashAlerts(user.distributorId);
  return NextResponse.json(await latestActivity(5), { headers: { "Cache-Control": "no-store" } });
}
