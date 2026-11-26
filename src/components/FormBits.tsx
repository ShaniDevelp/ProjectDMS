import { CircleAlertIcon, CircleCheckIcon, Loader2Icon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Inline form message (error by default). Renders nothing when there is no text. */
export function FormAlert({ children, ok = false, className }: { children?: ReactNode; ok?: boolean; className?: string }) {
  if (!children) return null;
  const Icon = ok ? CircleCheckIcon : CircleAlertIcon;
  return (
    <p
      role={ok ? "status" : "alert"}
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm animate-in fade-in-0 slide-in-from-top-1 duration-200",
        ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800",
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** Button that shows a spinner + `pendingLabel` while a submit is running. Uses the app's `.btn-*` classes. */
export function PendingButton({
  pending,
  pendingLabel,
  children,
  variant = "primary",
  className,
  disabled,
  ...rest
}: ComponentProps<"button"> & { pending: boolean; pendingLabel?: ReactNode; variant?: "primary" | "default" | "danger" }) {
  return (
    <button
      type="submit"
      {...rest}
      disabled={pending || disabled}
      className={cn(variant === "primary" ? "btn-primary" : variant === "danger" ? "btn-danger" : "btn", className)}
    >
      {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden />}
      {pending ? (pendingLabel ?? children) : children}
    </button>
  );
}
