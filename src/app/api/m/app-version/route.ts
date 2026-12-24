import { connection } from "next/server";
import { compareVersions, currentRelease } from "@/lib/app-release";
import { json } from "@/server/mobile-api";

/**
 * GET /api/m/app-version?v=1.0.0 → { latest, min, url, update, required }. No sign-in: the app asks on launch,
 * signed in or not. `url` is absolute so the phone's browser can open it.
 */
export async function GET(req: Request) {
  await connection();
  const r = currentRelease();
  const reqUrl = new URL(req.url);
  const v = reqUrl.searchParams.get("v")?.trim() ?? "";
  const url = r.url ? new URL(r.url, reqUrl.origin).toString() : null;
  const known = /^\d+(\.\d+)*$/.test(v);
  return json({
    latest: r.version,
    min: r.min,
    url,
    update: !!url && known && compareVersions(v, r.version) < 0,
    required: !!url && known && compareVersions(v, r.min) < 0,
  });
}
