"use client";

import { BellIcon, CheckCheckIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { markNotificationsReadAction } from "@/app/actions";
import { activityDetail, ActivityIcon, ActivitySentence } from "@/components/ActivityItem";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SoundToggle } from "@/components/SoundToggle";
import { Skeleton } from "@/components/ui/skeleton";
import { ACTIONS, isAction, timeAgo, type Activity } from "@/lib/activity-meta";
import { chime, unlockSound, type ChimeTone } from "@/lib/chime";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type Data = { unread: number; items: Activity[]; fresh?: Activity[] };

const POLL_MS = 5_000;
const HIDDEN_POLL_MS = 15_000;
const MAX_TOASTS = 3;

const toneOf = (a: Activity): ChimeTone => {
  const t = isAction(a.action) ? ACTIONS[a.action].tone : "gray";
  return t === "red" ? "bad" : t === "green" ? "good" : "info";
};

/** Bell with unread count; opens the latest 5 and a link to all. `dark` = on the slate phone top bar. */
export function NotificationBell({ dark = false }: { dark?: boolean }) {
  const path = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const lastId = useRef<number | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const box = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    // Two bells exist (desktop header + phone bar); only the visible one fetches.
    if (!box.current || box.current.offsetParent === null) return;
    try {
      const after = lastId.current;
      const res = await fetch(after === null ? "/api/notifications" : `/api/notifications?after=${after}`, { cache: "no-store" });
      if (res.ok) {
        const d = (await res.json()) as Data;
        const fresh = d.fresh ?? [];
        // Something done by a salesperson, delivery man or another admin: show it, ring, and refresh the screen's data.
        if (after !== null && fresh.length) {
          fresh.slice(-MAX_TOASTS).forEach((a) => {
            const detail = activityDetail(a);
            toast(<ActivitySentence a={a} />, {
              icon: <ActivityIcon action={a.action} size="sm" />,
              description: detail || undefined,
              duration: 8000,
              action: { label: "Open", onClick: () => window.open(`/notifications/open/${a.id}`, "_self") },
            });
          });
          if (fresh.length > MAX_TOASTS) toast.info(`${fresh.length - MAX_TOASTS} more updates`);
          chime(fresh.some((a) => toneOf(a) === "bad") ? "bad" : toneOf(fresh[fresh.length - 1]));
          router.refresh();
        }
        lastId.current = Math.max(after ?? 0, d.items[0]?.id ?? 0, ...fresh.map((a) => a.id));
        setData(d);
        setNow(Date.now());
      }
    } catch {
      /* offline: keep what we have */
    }
  }, [router]);

  // Refresh after every navigation (actions redirect/refresh), every few seconds, and when the tab comes back.
  useEffect(() => {
    void load();
  }, [load, path, params]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      void load();
      t = setTimeout(tick, document.visibilityState === "visible" ? POLL_MS : HIDDEN_POLL_MS);
    };
    t = setTimeout(tick, POLL_MS);
    const unlock = unlockSound();
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    window.addEventListener("resize", onFocus);
    window.addEventListener("dms:notifications", onFocus);
    return () => {
      window.removeEventListener("dms:notifications", onFocus);
      clearTimeout(t);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("resize", onFocus);
    };
  }, [load]);

  // Close on navigation.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset UI on route change
    setOpen(false);
  }, [path, params]);

  const onOpenChange = (o: boolean) => {
    if (o) void load();
    setOpen(o);
  };

  const readAll = async () => {
    setData((d) => (d ? { unread: 0, items: d.items.map((i) => ({ ...i, read: true })) } : d));
    await markNotificationsReadAction();
    toast.success("All notifications marked as read");
    void load();
  };

  const unread = data?.unread ?? 0;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        ref={box}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className={cn(
          "relative rounded-full p-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          dark
            ? "text-slate-300 hover:bg-slate-800 hover:text-white data-[state=open]:bg-slate-800 data-[state=open]:text-white"
            : "text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground",
        )}
      >
        <BellIcon className="size-5" />
        {unread > 0 && (
          <span
            className={cn(
              "absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] leading-none font-bold text-white ring-2 animate-in zoom-in-50",
              dark ? "ring-slate-900" : "ring-background",
            )}
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </PopoverTrigger>

      <PopoverContent align="end" sideOffset={8} className="w-[min(24rem,calc(100vw-2rem))] overflow-hidden p-0" aria-label="Latest notifications">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <div className="text-sm font-semibold text-foreground">Notifications</div>
            <div className="text-xs text-muted-foreground">{unread ? `${unread} unread` : "All caught up"}</div>
          </div>
          <span className="flex items-center gap-1">
          <SoundToggle />
          {unread > 0 && (
            <button type="button" onClick={readAll} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50">
              <CheckCheckIcon className="size-3.5" />
              Mark all as read
            </button>
          )}
          </span>
        </div>

        {!data ? (
          <div className="space-y-3 px-4 py-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex gap-3">
                <Skeleton className="size-8 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-4/5" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : data.items.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">
            Nothing yet.
          </div>
        ) : (
          <ul className="max-h-[60vh] divide-y overflow-y-auto">
            {data.items.map((a) => {
              const detail = activityDetail(a);
              return (
                <li key={a.id}>
                  <a href={`/notifications/open/${a.id}`} className={cn("flex gap-3 px-4 py-3 hover:bg-accent", !a.read && "bg-sky-50/60")}>
                    <ActivityIcon action={a.action} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-snug text-slate-600">
                        <ActivitySentence a={a} />
                      </span>
                      {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
                      <span className="mt-0.5 block text-xs text-muted-foreground/80">{timeAgo(a.at, now)}</span>
                    </span>
                    {!a.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-sky-500" aria-label="Unread" />}
                  </a>
                </li>
              );
            })}
          </ul>
        )}

        <Link href="/notifications" className="block border-t bg-muted/50 px-4 py-2.5 text-center text-sm font-medium text-sky-700 hover:bg-muted">
          See all notifications →
        </Link>
      </PopoverContent>
    </Popover>
  );
}
