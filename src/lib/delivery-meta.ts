/** Shared (client + server) wording for deliveries. */

export type DeliveryStatus = "assigned" | "out" | "delivered" | "partial" | "failed" | "cancelled";

export const DELIVERY_LABEL: Record<DeliveryStatus, string> = {
  assigned: "Assigned",
  out: "Out for delivery",
  delivered: "Delivered",
  partial: "Partly delivered",
  failed: "Not delivered",
  cancelled: "Taken back",
};

export const DELIVERY_TONE: Record<DeliveryStatus, "gray" | "blue" | "amber" | "green" | "red"> = {
  assigned: "amber",
  out: "blue",
  delivered: "green",
  partial: "amber",
  failed: "red",
  cancelled: "gray",
};

/** A stop still waiting for the delivery man. */
export const isOpenDelivery = (s: string) => s === "assigned" || s === "out";

/** Why goods did not reach the shop. */
export const SHORT_REASONS = {
  refused: "Shop refused it",
  damaged: "Damaged",
  closed: "Shop was closed",
  wrong: "Wrong or extra item",
  other: "Other",
} as const;
export type ShortReason = keyof typeof SHORT_REASONS;
export const isShortReason = (r: string): r is ShortReason => r in SHORT_REASONS;

/** What a delivery man is doing right now, for the admin's live board. */
export type ManState = "on_route" | "waiting" | "done" | "idle";

export const MAN_STATE: Record<ManState, { label: string; tone: "gray" | "blue" | "amber" | "green" }> = {
  on_route: { label: "On route", tone: "blue" },
  waiting: { label: "Not started", tone: "amber" },
  done: { label: "Finished", tone: "green" },
  idle: { label: "No deliveries", tone: "gray" },
};

/** Where an invoice is on its way to the shop (shown in the Sales Invoices list). */
export type InvoiceDelivery = "not_delivered" | "assigned" | "out" | "delivered" | "partial";

export const INVOICE_DELIVERY: Record<InvoiceDelivery, { label: string; tone: "gray" | "blue" | "amber" | "green" | "red" }> = {
  not_delivered: { label: "Not delivered", tone: "amber" },
  assigned: { label: "Assigned to delivery man", tone: "blue" },
  out: { label: "Out for delivery", tone: "blue" },
  delivered: { label: "Delivered", tone: "green" },
  partial: { label: "Partly delivered", tone: "amber" },
};

/** `last` = status of the newest delivery of this invoice that was not taken back. */
export function invoiceDelivery(delivered: boolean, last: string | null): InvoiceDelivery {
  if (last === "assigned") return "assigned";
  if (last === "out") return "out";
  if (delivered) return last === "partial" ? "partial" : "delivered";
  return "not_delivered";
}

/** Header reason on a sales return. */
export const RETURN_REASON_LABEL: Record<string, string> = {
  unsold: "Shop did not take it",
  damaged: "Damaged",
  expired: "Expired",
  wrong_item: "Wrong or extra item",
  other: "Other",
};

/** What happened to returned goods. */
export const RETURN_STOCK_LABEL = {
  good: { label: "Back in stock", tone: "green" },
  damaged: { label: "Damaged, not restocked", tone: "amber" },
  mixed: { label: "Part restocked, part damaged", tone: "amber" },
} as const;
