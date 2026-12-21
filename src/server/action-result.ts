import { ZodError } from "zod";
import { AuthError } from "@/server/auth/dal";
import { DomainError } from "@/server/util";

/** On failure, `id` is set when a draft was saved but could not be submitted. */
export type ActionResult = { ok: true; id?: number; ids?: number[]; warning?: string } | { ok: false; error: string; id?: number };

/** Turn anything a server action can throw into a message that is safe to show. */
export function toError(e: unknown): ActionResult {
  if (e instanceof AuthError) return { ok: false, error: e.message };
  if (e instanceof DomainError) return { ok: false, error: e.message };
  if (e instanceof ZodError) {
    const i = e.issues[0];
    // Our own messages already name the field ("Phone is required"); built-in ones need the path.
    const own = /required|looks/i.test(i.message);
    return { ok: false, error: own ? i.message : `${i.path.join(".") || "Input"}: ${i.message}` };
  }
  // Drizzle wraps pg errors; the Postgres code lives on `cause`.
  const pgCode = (e as { cause?: { code?: string } })?.cause?.code ?? (e as { code?: string })?.code;
  if (pgCode === "23505") return { ok: false, error: "That name or code already exists" };
  console.error(e);
  return { ok: false, error: "Something went wrong. Check the server log." };
}
