"use client";

import { CircleAlertIcon, InfoIcon, Loader2Icon, TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const TONE = {
  danger: { icon: "bg-red-100 text-red-600", btn: "bg-red-600 text-white hover:bg-red-700" },
  warning: { icon: "bg-amber-100 text-amber-600", btn: "bg-amber-600 text-white hover:bg-amber-700" },
  info: { icon: "bg-sky-100 text-sky-600", btn: "" },
} as const;

/**
 * Yes/no popup for destructive or important actions. Shows the server's error inside the
 * popup (so the user sees *why* it failed) instead of closing it.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = "Go back",
  tone = "danger",
  pending = false,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  /** Omit to show an information-only popup with a single close button. */
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: keyof typeof TONE;
  pending?: boolean;
  error?: string | null;
  onConfirm?: () => void;
  onClose: () => void;
}) {
  const t = TONE[tone];
  const Icon = tone === "info" ? InfoIcon : TriangleAlertIcon;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
        <DialogHeader className="flex-row items-start gap-4 text-left">
          <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", t.icon)} aria-hidden>
            <Icon className="size-5" />
          </span>
          <div className="min-w-0 flex-1 space-y-2 pt-0.5">
            <DialogTitle className="text-base leading-snug">{title}</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">{children}</div>
            </DialogDescription>
          </div>
        </DialogHeader>
        {error && (
          <div role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800 animate-in fade-in-0 slide-in-from-top-1">
            <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        <DialogFooter className="border-t pt-4">
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            {confirmLabel ? cancelLabel : "Close"}
          </Button>
          {confirmLabel && onConfirm && (
            <Button type="button" className={t.btn} disabled={pending} onClick={onConfirm} autoFocus>
              {pending && <Loader2Icon className="animate-spin" />}
              {pending ? "Working…" : confirmLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
