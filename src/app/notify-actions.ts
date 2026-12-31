"use server";

import { toError, type ActionResult } from "@/server/action-result";
import { authorize } from "@/server/auth/dal";
import { markMineRead } from "@/server/notify";

/** Mark the signed-in person's own notifications read: the given ids, or all of them. */
export async function markMyNotificationsReadAction(ids?: number[]): Promise<ActionResult> {
  try {
    const me = await authorize("admin", "salesperson", "delivery", "owner");
    await markMineRead(me.id, ids?.filter((i) => Number.isInteger(i) && i > 0));
    return { ok: true };
  } catch (e) {
    return toError(e);
  }
}
