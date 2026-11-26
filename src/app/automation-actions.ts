"use server";

import { revalidatePath } from "next/cache";
import { toError, type ActionResult } from "@/server/action-result";
import { authorize } from "@/server/auth/dal";
import { logDoc } from "@/server/activity";
import { createReorderDraft } from "@/server/reorder";

/** Smart reorder → one DRAFT purchase order for the ticked items of one supplier. */
export async function createReorderDraftAction(input: unknown): Promise<ActionResult & { no?: string }> {
  try {
    await authorize("admin");
    const po = await createReorderDraft(input);
    await logDoc("created", "purchase_order", po.id, undefined, "Made by Smart reorder");
    revalidatePath("/reorder");
    return { ok: true, id: po.id, no: po.no };
  } catch (e) {
    return toError(e);
  }
}
