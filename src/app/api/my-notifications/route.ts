import { NextResponse } from "next/server";
import { authorize } from "@/server/auth/dal";
import { denied } from "@/server/auth/guard";
import { myNotifications } from "@/server/notify";

/** GET /api/my-notifications → the signed-in person's own latest notifications + unread count. */
export async function GET() {
  const no = await denied("admin", "salesperson", "delivery", "owner");
  if (no) return no;
  const me = await authorize("admin", "salesperson", "delivery", "owner");
  return NextResponse.json(await myNotifications(me.id, 15), { headers: { "Cache-Control": "no-store" } });
}
