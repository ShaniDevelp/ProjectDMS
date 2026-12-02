"use client";

import { useLinkStatus } from "next/link";
import { cn } from "@/lib/utils";

/**
 * Put inside a <Link>: a small spinner that fades in while that link's page is still on its way
 * (only when it was not prefetched yet). Always rendered, so it never shifts the layout.
 */
export function LinkPending({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none size-3.5 shrink-0 rounded-full border-2 border-current border-t-transparent transition-opacity duration-150",
        pending ? "animate-spin opacity-70" : "opacity-0",
        className,
      )}
    />
  );
}
