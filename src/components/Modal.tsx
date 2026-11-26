"use client";

import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * Centered dialog (shadcn Dialog: animated open/close, focus trap, Escape / outside click closes).
 * Same API as before so every caller keeps working.
 */
export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  wide = false,
}: {
  open: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className={cn("flex max-h-[92vh] flex-col gap-0 p-0", wide ? "sm:max-w-4xl" : "sm:max-w-xl")}
        onOpenAutoFocus={(e) => {
          // Focus the first field so the user can type straight away.
          const first = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea");
          if (first) {
            e.preventDefault();
            first.focus();
          }
        }}
      >
        <DialogHeader className="border-b px-5 py-4 pr-12 text-left">
          <DialogTitle className="text-base">{title}</DialogTitle>
          {subtitle ? <DialogDescription className="text-xs">{subtitle}</DialogDescription> : <DialogDescription className="sr-only">Dialog</DialogDescription>}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
