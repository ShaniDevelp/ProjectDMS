import { headers } from "next/headers";
import { destroySession } from "@/server/auth/session";
import { json } from "@/server/mobile-api";

/** POST /api/m/logout → ends this phone's session (and with it, its push token). */
export async function POST() {
  const token = (await headers()).get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (token) await destroySession(token);
  return json({ ok: true });
}
