"use client";

import { Loader2Icon, TruckIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { startRouteAction } from "@/app/delivery-actions";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** "Start deliveries": every assigned stop becomes "out for delivery", and the admin sees him on the road. */
export function StartRouteButton({ count, stopId, className, grow }: { count?: number; stopId?: number; className?: string; /** Fill the remaining width of a flex row. */ grow?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className={cn(grow && "min-w-0 flex-1")}>
      <button
        type="button"
        className={cn(className ?? "btn-primary h-12 w-full px-4 text-base sm:w-auto", grow && "w-full")}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await startRouteAction(stopId);
            if (!r.ok) {
              toast.error(r.error);
              return setError(r.error);
            }
            toast.success(stopId ? "Out for delivery" : "Deliveries started");
            router.refresh();
          })
        }
      >
        {pending ? <Loader2Icon className="animate-spin" /> : <TruckIcon />}
        {pending ? "Starting…" : stopId ? "Out for delivery" : `Start deliveries (${count} stop${count === 1 ? "" : "s"})`}
      </button>
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
  );
}
