"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { authorize, AuthError } from "@/server/auth/dal";
import { saveBusiness } from "@/server/business";
import { DomainError } from "@/server/util";

export async function saveBusinessAction(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const me = await authorize("admin");
    await saveBusiness(me.distributorId, input);
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    if (e instanceof DomainError || e instanceof AuthError) return { ok: false, error: e.message };
    if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? "Check the form" };
    console.error(e);
    return { ok: false, error: "Something went wrong. Check the server log." };
  }
}
