import {
  ArrowRightIcon,
  BanknoteIcon,
  CheckIcon,
  CircleDotIcon,
  CircleXIcon,
  FilePlus2Icon,
  LockIcon,
  LockOpenIcon,
  PaperclipIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  Trash2Icon,
  type LucideIcon,
} from "lucide-react";
import { ACTIONS, entityLabel, isAction, TONE_DOT, type Activity } from "@/lib/activity-meta";
import { fmtMoney } from "@/lib/docs-meta";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  created: FilePlus2Icon,
  submitted: CheckIcon,
  cancelled: CircleXIcon,
  deleted: Trash2Icon,
  closed: LockIcon,
  reopened: LockOpenIcon,
  added: PlusIcon,
  assigned: ArrowRightIcon,
  delivered: CheckIcon,
  failed: CircleXIcon,
  started: PlayIcon,
  updated: PencilIcon,
  file_added: PaperclipIcon,
  file_removed: PaperclipIcon,
  cash_pending: BanknoteIcon,
};

/** Round, tinted icon for an action (green tick for submitted, red for cancelled, …). */
export function ActivityIcon({ action, size = "md" }: { action: string; size?: "sm" | "md" }) {
  const tone = isAction(action) ? ACTIONS[action].tone : "gray";
  const Icon = ICONS[action] ?? CircleDotIcon;
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-full", size === "sm" ? "size-8" : "size-9", TONE_DOT[tone])} aria-hidden>
      <Icon className="size-4" strokeWidth={2} />
    </span>
  );
}

/** "**Admin** submitted **Sales Invoice SI-2026-0012**" */
export function ActivitySentence({ a }: { a: Activity }) {
  const verb = isAction(a.action) ? ACTIONS[a.action].verb : a.action;
  const what = entityLabel(a.entityKind);
  return (
    <>
      <span className="font-semibold text-foreground">{a.actor}</span> {verb}
      {a.action === "created" ? " for" : ""} {what}{" "}
      {a.ref && <span className={cn("font-semibold text-foreground", a.action === "deleted" && "line-through decoration-muted-foreground")}>{a.ref}</span>}
    </>
  );
}

/** Second line: party · amount · note. */
export function activityDetail(a: Activity) {
  return [a.party, a.amount !== null && a.amount !== 0 ? fmtMoney(a.amount) : null, a.note].filter(Boolean).join(" · ");
}
