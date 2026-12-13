"use server";

import { toError, type ActionResult } from "@/server/action-result";
import { authorize } from "@/server/auth/dal";
import { logActivity } from "@/server/activity";
import { createRepItem, createRepOrder, createRepShop } from "@/server/rep";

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

/** A salesperson adds a shop or an item from their own screens. The admin is notified (activity log). */
export async function saveRepMasterAction(
  kind: "customers" | "items",
  input: unknown,
): Promise<{ ok: true; id?: number; row?: Record<string, unknown> } | { ok: false; error: string }> {
  try {
    const user = await authorize("salesperson");
    const row = kind === "customers" ? await createRepShop(user, input) : await createRepItem(user, input);
    await logActivity({ action: "added", entityKind: kind, entityId: row.id, ref: row.name, note: `Added by ${user.name} (salesperson)` });
    return { ok: true, id: row.id, row: JSON.parse(JSON.stringify(row)) };
  } catch (e) {
    const res = toError(e);
    return res.ok ? { ok: false, error: "Unknown error" } : { ok: false, error: res.error };
  }
}
