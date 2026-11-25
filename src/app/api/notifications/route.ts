import { NextResponse } from "next/server";
import { denied } from "@/server/auth/guard";
import { latestActivity } from "@/server/activity";

/** GET /api/notifications → { unread, items: latest 5 } for the bell. */
export async function GET() {
  const no = await denied("admin");
  if (no) return no;
  return NextResponse.json(await latestActivity(5), { headers: { "Cache-Control": "no-store" } });
}
