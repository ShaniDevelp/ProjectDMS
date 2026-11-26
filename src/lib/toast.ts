"use client";

import { toast as sonner } from "sonner";

/** App toast (shadcn Sonner). `toast.success("Saved")`, `toast.error("…")`, `toast.warning(…)`, `toast.loading(…)`. */
export const toast = sonner;

/**
 * Shows the outcome of a server action that returns `{ error?: string }` (or a plain string error).
 * Returns the error (or null) so callers can still show it inline next to the form.
 */
export function toastResult(res: unknown, success?: string): string | null {
  const err =
    typeof res === "string" ? res : res && typeof res === "object" && "error" in res && typeof (res as { error?: unknown }).error === "string" ? (res as { error: string }).error : null;
  if (err) toast.error(err);
  else if (success) toast.success(success);
  return err || null;
}
