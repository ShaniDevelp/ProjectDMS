import { NextResponse, type NextRequest } from "next/server";
import { activityTarget } from "@/lib/activity-meta";
import { denied } from "@/server/auth/guard";
import { getActivity, markRead } from "@/server/activity";

/** GET /notifications/open/12 → mark it read, then go to the thing it is about. */
export async function GET(req: NextRequest, ctx: RouteContext<"/notifications/open/[id]">) {
  const no = await denied("admin");
  if (no) return no;
  const id = Number((await ctx.params).id);
  const a = Number.isInteger(id) && id > 0 ? await getActivity(id) : null;
  if (a) await markRead([a.id]);
  const to = a ? activityTarget(a) : null;
  return NextResponse.redirect(new URL(to ?? "/notifications", req.url), 303);
}
