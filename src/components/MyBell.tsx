"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { markMyNotificationsReadAction } from "@/app/notify-actions";
import { timeAgo } from "@/lib/activity-meta";
import type { MyNotification } from "@/server/notify";

type Data = { unread: number; items: MyNotification[] };
const POLL_MS = 15000;

/**
 * Bell for salespeople and delivery men: their own notifications (e.g. "New delivery assigned to you").
 * Checks every few seconds while the app is open; a new one pops up as a banner, vibrates the phone and,
 * if allowed, shows a system notification.
 */
export function MyBell() {
  const [data, setData] = useState<Data | null>(null);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<MyNotification | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [perm, setPerm] = useState<NotificationPermission | "none">(() => (typeof Notification === "undefined" ? "none" : Notification.permission));
  const box = useRef<HTMLDivElement>(null);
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
          setToast(fresh[0]);
          navigator.vibrate?.(200);
          if ("Notification" in window && Notification.permission === "granted") {
            try {
              new Notification(fresh[0].title, { body: fresh[0].body ?? undefined, tag: `dms-${fresh[0].id}` });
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
  }, []);

  useEffect(() => {
    void load();
    const tick = () => document.visibilityState === "visible" && void load();
    const id = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && data && data.unread > 0) {
      void markMyNotificationsReadAction().then(() => setData((d) => (d ? { unread: 0, items: d.items.map((i) => ({ ...i, read: true })) } : d)));
    }
  };

  const enableAlerts = async () => setPerm(await Notification.requestPermission());
  const unread = data?.unread ?? 0;

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={toggle} aria-label={unread ? `${unread} new notifications` : "Notifications"} aria-expanded={open} className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-4 text-white">{unread > 9 ? "9+" : unread}</span>}
      </button>

      {open && (
        <div className="fixed inset-x-4 top-16 z-50 max-h-[75vh] overflow-y-auto sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-1 sm:w-80 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 px-3 py-2 text-sm font-semibold text-slate-800">Notifications</div>
          {!data || data.items.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-slate-400">Nothing yet. New work shows up here.</p>
          ) : (
            <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
              {data.items.map((n) => {
                const inner = (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900">{n.title}</span>
                      <span className="shrink-0 text-[11px] text-slate-400">{timeAgo(n.at, now)}</span>
                    </div>
                    {n.body && <p className="mt-0.5 text-xs text-slate-500">{n.body}</p>}
                  </>
                );
                return (
                  <li key={n.id} className={n.read ? "" : "bg-sky-50/60"}>
                    {n.href ? (
                      <Link href={n.href} onClick={() => setOpen(false)} className="block px-3 py-2.5 hover:bg-slate-50">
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
            <button type="button" onClick={enableAlerts} className="w-full border-t border-slate-100 px-3 py-2 text-left text-xs font-medium text-sky-700 hover:bg-sky-50">
              Turn on phone alerts for new work
            </button>
          )}
        </div>
      )}

      {toast && (
        <div role="status" className="fixed inset-x-4 top-16 z-50 mx-auto max-w-sm rounded-lg border border-sky-200 bg-white p-3 shadow-lg sm:left-auto sm:right-6 sm:mx-0">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-900">{toast.title}</div>
              {toast.body && <p className="text-xs text-slate-500">{toast.body}</p>}
              {toast.href && (
                <Link href={toast.href} onClick={() => setToast(null)} className="mt-1 inline-block text-xs font-medium text-sky-700 hover:underline">
                  Open
                </Link>
              )}
            </div>
            <button type="button" aria-label="Dismiss" onClick={() => setToast(null)} className="text-slate-400 hover:text-slate-700">
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
