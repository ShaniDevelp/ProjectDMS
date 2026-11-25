"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { startRouteAction } from "@/app/delivery-actions";

/** "Start deliveries": every assigned stop becomes "out for delivery", and the admin sees him on the road. */
export function StartRouteButton({ count, stopId, className }: { count?: number; stopId?: number; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        className={className ?? "btn-primary w-full px-4 py-3 text-base sm:w-auto"}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await startRouteAction(stopId);
            if (!r.ok) return setError(r.error);
            router.refresh();
          })
        }
      >
        {pending ? "Starting…" : stopId ? "Out for delivery" : `Start deliveries (${count} stop${count === 1 ? "" : "s"})`}
      </button>
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  );
}
