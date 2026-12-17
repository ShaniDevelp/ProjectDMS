"use client";

import { BellIcon, BellRingIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { markMyNotificationsReadAction } from "@/app/notify-actions";
import { SoundToggle } from "@/components/SoundToggle";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { timeAgo } from "@/lib/activity-meta";
import { chime, unlockSound } from "@/lib/chime";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { MyNotification } from "@/server/notify";

type Data = { unread: number; items: MyNotification[] };
const POLL_MS = 5000;

/**
 * Bell for salespeople and delivery men: their own notifications (e.g. "New delivery assigned to you").
 * Checks every few seconds while the app is open; a new one pops up as a toast, vibrates the phone and,
 * if allowed, shows a system notification.
 */
export function MyBell() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [perm, setPerm] = useState<NotificationPermission | "none">(() => (typeof Notification === "undefined" ? "none" : Notification.permission));
  const lastId = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/my-notifications", { cache: "no-store" });
      if (!res.ok) return;
      const d = (await res.json()) as Data;
      const top = d.items[0]?.id ?? 0;
      if (lastId.current !== null && top > lastId.current) {
        const fresh = d.items.filter((i) => i.id > lastId.current! && !i.read);
        if (fresh.length) {
          const n = fresh[0];
          toast.info(n.title, {
            description: n.body ?? undefined,
            duration: 8000,
            action: n.href ? { label: "Open", onClick: () => router.push(n.href!) } : undefined,
          });
          chime();
          router.refresh();
          if ("Notification" in window && Notification.permission === "granted") {
            try {
              new Notification(n.title, { body: n.body ?? undefined, tag: `dms-${n.id}` });
            } catch {
              /* some browsers only allow this from a service worker */
            }
          }
        }
      }
      lastId.current = Math.max(lastId.current ?? 0, top);
      setData(d);
      setNow(Date.now());
    } catch {
      /* offline: try again next time */
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first fetch on mount
    void load();
    const tick = () => document.visibilityState === "visible" && void load();
    const id = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    const unlock = unlockSound();
    return () => {
      clearInterval(id);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next && data && data.unread > 0) {
      void markMyNotificationsReadAction().then(() => setData((d) => (d ? { unread: 0, items: d.items.map((i) => ({ ...i, read: true })) } : d)));
    }
  };

  const enableAlerts = async () => {
    const p = await Notification.requestPermission();
    setPerm(p);
    if (p === "granted") toast.success("Phone alerts are on");
    else toast.warning("Alerts were not allowed");
  };
  const unread = data?.unread ?? 0;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        aria-label={unread ? `${unread} new notifications` : "Notifications"}
        className="relative rounded-lg p-2 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-accent data-[state=open]:text-foreground"
      >
        {unread > 0 ? <BellRingIcon className="size-5" /> : <BellIcon className="size-5" />}
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] leading-4 font-bold text-white animate-in zoom-in-50">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </PopoverTrigger>

      <PopoverContent align="end" sideOffset={8} collisionPadding={12} className="w-[calc(100vw-1.5rem)] overflow-hidden p-0 sm:w-80">
        <div className="flex items-center justify-between border-b py-1.5 pr-1.5 pl-3 text-sm font-semibold text-foreground">
          Notifications
          <SoundToggle />
        </div>
        {!data || data.items.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing yet.</p>
        ) : (
          <ul className="max-h-[60vh] divide-y overflow-y-auto">
            {data.items.map((n) => {
              const inner = (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">{n.title}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{timeAgo(n.at, now)}</span>
                  </div>
                  {n.body && <p className="mt-0.5 text-xs text-muted-foreground">{n.body}</p>}
                </>
              );
              return (
                <li key={n.id} className={cn(!n.read && "bg-sky-50/60")}>
                  {n.href ? (
                    <Link href={n.href} onClick={() => setOpen(false)} className="block px-3 py-2.5 hover:bg-accent">
                      {inner}
                    </Link>
                  ) : (
                    <div className="px-3 py-2.5">{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {perm === "default" && (
          <button type="button" onClick={enableAlerts} className="w-full border-t px-3 py-2.5 text-left text-xs font-medium text-sky-700 hover:bg-sky-50">
            Turn on phone alerts for new work
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
