"use server";

import { toError, type ActionResult } from "@/server/action-result";
import { authorize } from "@/server/auth/dal";
import { createRepOrder } from "@/server/rep";

/** A salesperson books an order for one of their shops. Admin-only actions stay in actions.ts. */
export async function createRepOrderAction(input: unknown): Promise<ActionResult> {
  try {
    const user = await authorize("salesperson");
    const so = await createRepOrder(user, input);
    return { ok: true, id: so.id };
  } catch (e) {
    return toError(e);
  }
}
