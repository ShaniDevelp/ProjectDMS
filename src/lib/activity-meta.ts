/** Shared (client + server) wording for the activity log / notifications. */
import { DOC_META, isDocKind, isMasterKind, docHref, type DocKind, type MasterKind } from "./docs-meta";

export const ACTIONS = {
  created: { label: "Saved as draft", verb: "saved a draft", tone: "gray" },
  submitted: { label: "Submitted", verb: "submitted", tone: "green" },
  cancelled: { label: "Cancelled", verb: "cancelled", tone: "red" },
  deleted: { label: "Deleted", verb: "deleted", tone: "red" },
  closed: { label: "Closed", verb: "closed", tone: "gray" },
  reopened: { label: "Reopened", verb: "reopened", tone: "blue" },
  added: { label: "Added", verb: "added", tone: "blue" },
  updated: { label: "Edited", verb: "edited", tone: "amber" },
  assigned: { label: "Assigned", verb: "assigned", tone: "blue" },
  delivered: { label: "Delivered", verb: "delivered", tone: "green" },
  failed: { label: "Not delivered", verb: "could not deliver", tone: "red" },
  started: { label: "Started", verb: "started", tone: "blue" },
  file_added: { label: "File attached", verb: "attached a file to", tone: "blue" },
  file_removed: { label: "File removed", verb: "removed a file from", tone: "amber" },
  cash_pending: { label: "Cash not handed in", verb: "has not handed in cash for", tone: "red" },
} as const;

export type ActivityAction = keyof typeof ACTIONS;
export type Tone = (typeof ACTIONS)[ActivityAction]["tone"];

export const isAction = (a: string): a is ActivityAction => a in ACTIONS;

/** Sidebar-style areas, used for filtering. */
export const AREAS = {
  selling: { label: "Selling", kinds: ["sales_order", "sales_invoice", "sales_return", "receipt"] },
  buying: { label: "Buying", kinds: ["purchase_order", "grn", "purchase_bill", "supplier_payment"] },
  stock: { label: "Stock", kinds: ["stock_transfer", "stock_adjustment"] },
  delivery: { label: "Deliveries", kinds: ["delivery"] },
  setup: { label: "Setup", kinds: ["customers", "items", "suppliers", "warehouses", "salespersons", "territories"] },
} as const;
export type Area = keyof typeof AREAS;

const MASTER_ONE: Record<MasterKind, string> = {
  customers: "customer",
  items: "item",
  suppliers: "supplier",
  warehouses: "warehouse",
  salespersons: "salesperson",
  territories: "area",
};

export type Activity = {
  id: number;
  at: string; // ISO
  actor: string;
  action: string;
  entityKind: string;
  entityId: number | null;
  ref: string | null;
  party: string | null;
  amount: number | null;
  note: string | null;
  read: boolean;
};

/** "Sales Invoice" / "customer" */
export function entityLabel(kind: string) {
  if (isDocKind(kind)) return DOC_META[kind].title;
  if (isMasterKind(kind)) return MASTER_ONE[kind];
  return kind.replace(/_/g, " ");
}

/** Where clicking the notification goes (null once the thing is deleted). */
export function activityTarget(a: Pick<Activity, "action" | "entityKind" | "entityId">): string | null {
  if (a.action === "deleted" || !a.entityId) return null;
  if (a.action === "cash_pending") return "/deliveries/cash";
  if (a.entityKind === "delivery") return "/deliveries";
  if (isDocKind(a.entityKind)) return docHref(a.entityKind as DocKind, a.entityId);
  if (a.entityKind === "customers") return `/customers/${a.entityId}/ledger`;
  if (isMasterKind(a.entityKind)) return `/masters/${a.entityKind}?edit=${a.entityId}`;
  return null;
}

/** Plain-text one-liner, e.g. "Admin submitted Sales Invoice SI-2026-0012". */
export function activityText(a: Activity) {
  const verb = isAction(a.action) ? ACTIONS[a.action].verb : a.action;
  const what = entityLabel(a.entityKind);
  const draft = a.action === "created" ? ` for ${what}` : ` ${what}`;
  return `${a.actor} ${verb}${draft}${a.ref ? ` ${a.ref}` : ""}`;
}

/** "just now", "5 min ago", "3 h ago", "Yesterday", "12 Nov". */
export function timeAgo(iso: string, now = Date.now()) {
  const t = Date.parse(iso);
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = new Date(t);
  const y = new Date(now - 86_400_000);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export const TONE_DOT: Record<Tone, string> = {
  gray: "bg-slate-100 text-slate-600",
  green: "bg-emerald-50 text-emerald-700",
  red: "bg-rose-50 text-rose-700",
  blue: "bg-sky-50 text-sky-700",
  amber: "bg-amber-50 text-amber-700",
};
