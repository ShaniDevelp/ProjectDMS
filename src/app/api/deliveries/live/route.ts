import { NextResponse } from "next/server";
import { authorize } from "@/server/auth/dal";
import { denied } from "@/server/auth/guard";
import { adminDeliveryData } from "@/server/delivery";

/** GET /api/deliveries/live → the admin's delivery board (polled every few seconds). */
export async function GET() {
  const no = await denied("admin");
  if (no) return no;
  const admin = await authorize("admin");
  return NextResponse.json(await adminDeliveryData(admin), { headers: { "Cache-Control": "no-store" } });
}
