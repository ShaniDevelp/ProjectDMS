"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authDb } from "@/db";
import { distributors, subscriptionPayments } from "@/db/schema";
import { getCurrentUser } from "@/server/auth/dal";
import { isSuperAdmin } from "@/server/auth/super";
import { adminLink } from "@/server/auth/team";
import { DomainError } from "@/server/util";

const Input = z.object({ id: z.number().int().positive(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date") });

/** Platform owner only: set the last day of a business's free trial. */
export async function setTrialEndAction(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await getCurrentUser();
  if (!me || !isSuperAdmin(me)) return { ok: false, error: "You are not allowed to do that" };
  const p = Input.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the date" };
  const end = new Date(`${p.data.date}T23:59:59Z`);
  if (Number.isNaN(end.getTime())) return { ok: false, error: "Pick a date" };
  const [row] = await authDb.update(distributors).set({ trialEndsAt: end }).where(eq(distributors.id, p.data.id)).returning({ id: distributors.id });
  if (!row) return { ok: false, error: "Business not found" };
  revalidatePath("/super");
  return { ok: true };
}

const Pay = z.object({ id: z.number().int().positive(), plan: z.enum(["starter", "growth", "scale"]), months: z.number().int().min(1).max(36), amount: z.number().min(0).max(1e9).optional() });

/** Platform owner only: a payment came in. Extends "paid until" from today (or from the current end if it is further) and switches the business on. */
export async function recordPaymentAction(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await getCurrentUser();
  if (!me || !isSuperAdmin(me)) return { ok: false, error: "You are not allowed to do that" };
  const p = Pay.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form" };
  const row = await authDb.transaction(async (tx) => {
    const [r] = await tx
      .update(distributors)
      .set({
        paidUntil: sql`(greatest(coalesce(${distributors.paidUntil}, current_date), current_date) + make_interval(months => ${p.data.months}))::date`,
        plan: p.data.plan,
        active: true,
      })
      .where(eq(distributors.id, p.data.id))
      .returning({ id: distributors.id, paidUntil: distributors.paidUntil });
    if (!r?.paidUntil) return null;
    await tx.insert(subscriptionPayments).values({
      distributorId: r.id,
      plan: p.data.plan,
      months: p.data.months,
      amount: p.data.amount ? String(p.data.amount) : null,
      paidUntil: r.paidUntil,
      recordedBy: me.id,
    });
    return r;
  });
  if (!row) return { ok: false, error: "Business not found" };
  revalidatePath("/super");
  return { ok: true };
}

export type AdminLinkResult =
  | { ok: true; path: string; kind: "invite" | "reset"; name: string; expiresAt: string; phone: string | null }
  | { ok: false; error: string };

/** Platform owner only: one-time password link for a business's admin who forgot the password. */
export async function adminLinkAction(userId: unknown): Promise<AdminLinkResult> {
  const me = await getCurrentUser();
  if (!me || !isSuperAdmin(me)) return { ok: false, error: "You are not allowed to do that" };
  const id = z.number().int().positive().safeParse(userId);
  if (!id.success) return { ok: false, error: "Admin not found" };
  try {
    const r = await adminLink(me.id, id.data);
    return { ok: true, path: `/accept/${r.token}`, kind: r.kind, name: r.user.name, expiresAt: r.expiresAt.toISOString(), phone: r.user.phone };
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: "Something went wrong. Check the server log." };
  }
}

/** Platform owner only: switch a business on or off (off = nobody of it can sign in). */
export async function setActiveAction(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await getCurrentUser();
  if (!me || !isSuperAdmin(me)) return { ok: false, error: "You are not allowed to do that" };
  const p = z.object({ id: z.number().int().positive(), active: z.boolean() }).safeParse(input);
  if (!p.success) return { ok: false, error: "Check the form" };
  if (p.data.id === me.distributorId && !p.data.active) return { ok: false, error: "You cannot switch off your own business" };
  const [row] = await authDb.update(distributors).set({ active: p.data.active }).where(eq(distributors.id, p.data.id)).returning({ id: distributors.id });
  if (!row) return { ok: false, error: "Business not found" };
  revalidatePath("/super");
  return { ok: true };
}
