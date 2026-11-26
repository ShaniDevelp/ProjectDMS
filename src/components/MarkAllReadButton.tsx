"use client";

import { CheckCheckIcon, Loader2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { markNotificationsReadAction } from "@/app/actions";
import { toast } from "@/lib/toast";

/** Marks every notification read, then refreshes the page and the bell. */
export function MarkAllReadButton() {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <button
      type="button"
      className="btn"
      disabled={busy}
      onClick={() =>
        start(async () => {
          const res = await markNotificationsReadAction();
          if (!res.ok) {
            toast.error(res.error || "Could not mark notifications as read");
            return;
          }
          toast.success("All notifications marked as read");
          window.dispatchEvent(new Event("dms:notifications"));
          router.refresh();
        })
      }
    >
      {busy ? <Loader2Icon className="animate-spin" /> : <CheckCheckIcon />}
      {busy ? "Marking…" : "Mark all as read"}
    </button>
  );
}
