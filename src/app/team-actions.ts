"use server";

import { ZodError } from "zod";
import { authorize, AuthError } from "@/server/auth/dal";
import { logActivity } from "@/server/activity";
import { deletePerson, deletePersonPreview, inviteUser, newLink, revokeInvite, savePerson, setActive, updateUser } from "@/server/auth/team";
import { DomainError } from "@/server/util";

export type TeamResult =
  | { ok: true; /** Relative link to hand to the person; the client adds the site origin. */ path?: string; kind?: "invite" | "reset"; name?: string; expiresAt?: string; /** WhatsApp the link straight to this number. */ phone?: string | null }
  | { ok: false; error: string };

function fail(e: unknown): TeamResult {
  if (e instanceof DomainError || e instanceof AuthError) return { ok: false, error: e.message };
  if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? "Check the form" };
  console.error(e);
  return { ok: false, error: "Something went wrong. Check the server log." };
}

export async function inviteUserAction(input: unknown): Promise<TeamResult> {
  try {
    const me = await authorize("admin");
    const r = await inviteUser(me, input);
    return { ok: true, path: `/accept/${r.token}`, kind: "invite", name: r.user.name, expiresAt: r.expiresAt.toISOString(), phone: r.user.phone };
  } catch (e) {
    return fail(e);
  }
}

/** New invite link (not joined yet) or password-reset link (already joined). */
export async function newLinkAction(userId: number): Promise<TeamResult> {
  try {
    const me = await authorize("admin");
    const r = await newLink(me, Number(userId));
    return { ok: true, path: `/accept/${r.token}`, kind: r.kind, name: r.user.name, expiresAt: r.expiresAt.toISOString(), phone: r.user.phone };
  } catch (e) {
    return fail(e);
  }
}

export async function updateUserAction(userId: number, input: unknown): Promise<TeamResult> {
  try {
    await updateUser(await authorize("admin"), Number(userId), input);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setActiveAction(userId: number, active: boolean): Promise<TeamResult> {
  try {
    await setActive(await authorize("admin"), Number(userId), Boolean(active));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function revokeInviteAction(userId: number): Promise<TeamResult> {
  try {
    await revokeInvite(await authorize("admin"), Number(userId));
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Add or edit a person and their login together (Team page). A new login returns its invite link. */
export async function savePersonAction(input: unknown): Promise<TeamResult> {
  try {
    const me = await authorize("admin");
    const isNew = !(input as { employeeId?: unknown; userId?: unknown } | null)?.employeeId && !(input as { userId?: unknown } | null)?.userId;
    const r = await savePerson(me, input);
    await logActivity({ action: isNew ? "added" : "updated", entityKind: "salespersons", entityId: r.employeeId, ref: String((input as { name?: unknown }).name ?? "") });
    return r.link
      ? { ok: true, path: `/accept/${r.link.token}`, kind: "invite", name: r.link.name, expiresAt: r.link.expiresAt.toISOString(), phone: r.link.phone }
      : { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Delete a person and their login together (refused once they are in documents or deliveries). */
export async function deletePersonAction(employeeId: number | null, userId: number | null, name: string): Promise<TeamResult> {
  try {
    await deletePerson(await authorize("admin"), { employeeId: employeeId ? Number(employeeId) : null, userId: userId ? Number(userId) : null });
    await logActivity({ action: "deleted", entityKind: "salespersons", entityId: employeeId ?? userId ?? 0, ref: String(name).slice(0, 120) });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export type DeletePreview = { ok: true; orders: number; invoices: number; returns: number; receipts: number; deliveries: number; shops: number } | { ok: false; error: string };

/** Counts of what a delete would take with it, for the warning. Changes nothing. */
export async function deletePersonPreviewAction(employeeId: number | null, userId: number | null): Promise<DeletePreview> {
  try {
    const r = await deletePersonPreview(await authorize("admin"), { employeeId: employeeId ? Number(employeeId) : null, userId: userId ? Number(userId) : null });
    return { ok: true, ...r };
  } catch (e) {
    const f = fail(e);
    return f.ok ? { ok: false, error: "Something went wrong" } : f;
  }
}