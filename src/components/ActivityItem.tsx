import type { ReactNode } from "react";
import { ACTIONS, entityLabel, isAction, TONE_DOT, type Activity } from "@/lib/activity-meta";
import { fmtMoney } from "@/lib/docs-meta";

const PATHS: Record<string, ReactNode> = {
  created: <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M12 18v-6M9 15h6" />,
  submitted: <path d="M20 6 9 17l-5-5" />,
  cancelled: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6M9 9l6 6" />
    </>
  ),
  deleted: <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />,
  closed: (
    <>
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </>
  ),
  reopened: (
    <>
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 9.9-1" />
    </>
  ),
  added: <path d="M12 5v14M5 12h14" />,
  assigned: <path d="M5 12h14M13 6l6 6-6 6" />,
  delivered: <path d="M20 6 9 17l-5-5" />,
  failed: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6M9 9l6 6" />
    </>
  ),
  started: <path d="m6 4 14 8-14 8z" />,
  updated: <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />,
  file_added: <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />,
  file_removed: <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />,
};

/** Round, tinted icon for an action (green tick for submitted, red for cancelled, …). */
export function ActivityIcon({ action, size = "md" }: { action: string; size?: "sm" | "md" }) {
  const tone = isAction(action) ? ACTIONS[action].tone : "gray";
  const box = size === "sm" ? "h-8 w-8" : "h-9 w-9";
  return (
    <span className={`flex ${box} shrink-0 items-center justify-center rounded-full ${TONE_DOT[tone]}`} aria-hidden>
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {PATHS[action] ?? <circle cx="12" cy="12" r="4" />}
      </svg>
    </span>
  );
}

/** "**Admin** submitted **Sales Invoice SI-2026-0012**" */
export function ActivitySentence({ a }: { a: Activity }) {
  const verb = isAction(a.action) ? ACTIONS[a.action].verb : a.action;
  const what = entityLabel(a.entityKind);
  return (
    <>
      <span className="font-semibold text-slate-900">{a.actor}</span> {verb}
      {a.action === "created" ? " for" : ""} {what}{" "}
      {a.ref && <span className={`font-semibold text-slate-900 ${a.action === "deleted" ? "line-through decoration-slate-400" : ""}`}>{a.ref}</span>}
    </>
  );
}

/** Second line: party · amount · note. */
export function activityDetail(a: Activity) {
  return [a.party, a.amount !== null && a.amount !== 0 ? fmtMoney(a.amount) : null, a.note].filter(Boolean).join(" · ");
}
