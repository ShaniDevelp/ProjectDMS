import { NextResponse, type NextRequest } from "next/server";
import { denied } from "@/server/auth/guard";
import { getCurrentUser } from "@/server/auth/dal";
import { activityAfter, latestActivity } from "@/server/activity";
import { raiseCashAlerts } from "@/server/cash-check";

// The bell polls every few seconds; late-cash alerts only need checking about once a minute per business.
const CASH_EVERY_MS = 60_000;
const cashCheckedAt = new Map<number, number>();

/**
 * GET /api/notifications → { unread, items: latest 5 } for the bell. Also raises late-cash alerts (cheap, idempotent).
 * With `?after=<id>` also `fresh`: what others did since entry <id>, for the live toast + sound.
 */
export async function GET(req: NextRequest) {
  const no = await denied("admin");
  if (no) return no;
  const user = await getCurrentUser();
  if (user && Date.now() - (cashCheckedAt.get(user.distributorId) ?? 0) > CASH_EVERY_MS) {
    cashCheckedAt.set(user.distributorId, Date.now());
    await raiseCashAlerts(user.distributorId);
  }
  const after = Number(req.nextUrl.searchParams.get("after"));
  const [latest, fresh] = await Promise.all([
    latestActivity(5),
    user && Number.isInteger(after) && after >= 0 && req.nextUrl.searchParams.has("after") ? activityAfter(after, user.id) : Promise.resolve([]),
  ]);
  return NextResponse.json({ ...latest, fresh }, { headers: { "Cache-Control": "no-store" } });
}
