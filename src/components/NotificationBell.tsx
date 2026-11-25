"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { markNotificationsReadAction } from "@/app/actions";
import { activityDetail, ActivityIcon, ActivitySentence } from "@/components/ActivityItem";
import { timeAgo, type Activity } from "@/lib/activity-meta";

type Data = { unread: number; items: Activity[] };

/** Bell with unread count; opens the latest 5 and a link to all. `dark` = on the slate phone top bar. */
export function NotificationBell({ dark = false }: { dark?: boolean }) {
  const path = usePathname();
  const params = useSearchParams();
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    // Two bells exist (desktop header + phone bar); only the visible one fetches.
    if (!box.current || box.current.offsetParent === null) return;
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (res.ok) {
        setData((await res.json()) as Data);
        setNow(Date.now());
      }
    } catch {
      /* offline: keep what we have */
    }
  }, []);

  // Refresh after every navigation (actions redirect/refresh), every 30 s, and when the tab comes back.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on route change
    void load();
  }, [load, path, params]);
  useEffect(() => {
    const t = setInterval(load, 30_000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    window.addEventListener("resize", onFocus);
    window.addEventListener("dms:notifications", onFocus);
    return () => {
      window.removeEventListener("dms:notifications", onFocus);
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("resize", onFocus);
    };
  }, [load]);

  // Close on navigation, outside click and Esc.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset UI on route change
    setOpen(false);
  }, [path, params]);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", click);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const toggle = () => {
    if (!open) void load();
    setOpen((o) => !o);
  };

  const readAll = async () => {
    setData((d) => (d ? { unread: 0, items: d.items.map((i) => ({ ...i, read: true })) } : d));
    await markNotificationsReadAction();
    void load();
  };

  const unread = data?.unread ?? 0;

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        className={`relative rounded-full p-2 ${dark ? "text-slate-300 hover:bg-slate-800 hover:text-white" : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"} ${open ? (dark ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-900") : ""}`}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unread > 0 && (
          <span className={`absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ${dark ? "ring-slate-900" : "ring-white"}`}>
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xl" role="dialog" aria-label="Latest notifications">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <div className="text-sm font-semibold text-slate-900">Notifications</div>
              <div className="text-xs text-slate-500">{unread ? `${unread} unread` : "All caught up"}</div>
            </div>
            {unread > 0 && (
              <button type="button" onClick={readAll} className="rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50">
                Mark all as read
              </button>
            )}
          </div>

          {!data ? (
            <div className="px-4 py-8 text-center text-sm text-slate-400">Loading…</div>
          ) : data.items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-500">
              Nothing yet.
              <div className="mt-1 text-xs text-slate-400">Saving an invoice, receiving goods or editing a shop shows up here.</div>
            </div>
          ) : (
            <ul className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
              {data.items.map((a) => {
                const detail = activityDetail(a);
                return (
                  <li key={a.id}>
                    <a href={`/notifications/open/${a.id}`} className={`flex gap-3 px-4 py-3 hover:bg-slate-50 ${a.read ? "" : "bg-sky-50/50"}`}>
                      <ActivityIcon action={a.action} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm leading-snug text-slate-600">
                          <ActivitySentence a={a} />
                        </span>
                        {detail && <span className="block truncate text-xs text-slate-500">{detail}</span>}
                        <span className="mt-0.5 block text-xs text-slate-400">{timeAgo(a.at, now)}</span>
                      </span>
                      {!a.read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-sky-500" aria-label="Unread" />}
                    </a>
                  </li>
                );
              })}
            </ul>
          )}

          <Link href="/notifications" className="block border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-center text-sm font-medium text-sky-700 hover:bg-slate-100">
            See all notifications →
          </Link>
        </div>
      )}
    </div>
  );
}
