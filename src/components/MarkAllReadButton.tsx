"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { markNotificationsReadAction } from "@/app/actions";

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
          await markNotificationsReadAction();
          window.dispatchEvent(new Event("dms:notifications"));
          router.refresh();
        })
      }
    >
      {busy ? "Marking…" : "✓ Mark all as read"}
    </button>
  );
}
