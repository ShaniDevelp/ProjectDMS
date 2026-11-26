import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { createPurchaseOrder } from "./purchasing";
import { DomainError, today, toNum } from "./util";

/**
 * Smart reorder: looks at how fast each item sells, what is in stock and what is already ordered, and suggests
 * what to buy from which supplier so the shelf does not run empty before the next delivery arrives.
 * It only ever makes DRAFT purchase orders; a person checks and confirms them.
 */

type Row = Record<string, unknown>;
const n = (v: unknown) => toNum(v as string);

/** Extra days of stock kept on top of the supplier's delivery time, so a late truck does not empty the shelf. */
export const SAFETY_DAYS = 3;
export const WINDOW_CHOICES = [30, 60, 90] as const;
export const COVER_CHOICES = [7, 14, 30] as const;

export type ReorderSettings = {
  /** Days of sales history used to measure speed. */
  windowDays: number;
  /** How many days of sales one order should last after it arrives. */
  coverDays: number;
};
export const DEFAULT_SETTINGS: ReorderSettings = { windowDays: 30, coverDays: 14 };

export type ItemFacts = {
  /** Pieces sold (after returns) inside the window. */
  sold: number;
  /** Pieces on hand in all warehouses and vans. */
  stock: number;
  /** Pieces ordered from suppliers (confirmed POs) and not yet received. */
  onOrder: number;
  /** Pieces sitting in draft POs (not confirmed yet). */
  inDraft: number;
  reorderLevel: number;
  pcsPerCarton: number;
  leadDays: number;
};

export type Urgency = "out" | "before_arrival" | "low";

export type Suggestion = {
  perDay: number;
  /** Days the current stock lasts at today's speed (null when it is not selling). */
  daysLeft: number | null;
  /** Below this (stock + on order) it is time to order. */
  orderPoint: number;
  /** What we want to have after ordering. */
  target: number;
  /** Suggested pieces to order, rounded up to whole cartons. */
  qty: number;
  urgency: Urgency;
};

/**
 * The maths, kept pure so it can be tested on its own.
 * order point = sold per day × (delivery days + safety days), but never below the item's own reorder level.
 * target      = sold per day × (delivery days + cover days), at least twice the reorder level.
 * suggest     = target − (stock + on order + in draft), rounded up to whole cartons.
 */
export function suggestFor(f: ItemFacts, s: ReorderSettings): Suggestion | null {
  const perDay = s.windowDays > 0 ? Math.max(0, f.sold) / s.windowDays : 0;
  const available = f.stock + f.onOrder + f.inDraft;
  const orderPoint = Math.max(Math.ceil(perDay * (f.leadDays + SAFETY_DAYS)), f.reorderLevel);
  if (orderPoint <= 0 || available > orderPoint) return null;
  const target = Math.max(Math.ceil(perDay * (f.leadDays + s.coverDays)), f.reorderLevel * 2, orderPoint + 1);
  const raw = target - available;
  if (raw <= 0) return null;
  const ppc = Math.max(1, f.pcsPerCarton);
  const qty = Math.ceil(raw / ppc) * ppc;
  const daysLeft = perDay > 0 ? Math.max(0, f.stock) / perDay : null;
  const urgency: Urgency = f.stock <= 0 ? "out" : daysLeft !== null && daysLeft < f.leadDays ? "before_arrival" : "low";
  return { perDay, daysLeft, orderPoint, target, qty, urgency };
}

export type ReorderLine = {
  itemId: number;
  code: string;
  name: string;
  ppc: number;
  rate: number;
  stock: number;
  onOrder: number;
  inDraft: number;
  sold: number;
  reorderLevel: number;
} & Suggestion;

export type ReorderGroup = {
  supplierId: number | null;
  supplier: string;
  leadDays: number;
  lines: ReorderLine[];
  total: number;
};

/** Every item that needs ordering, grouped by the supplier it was last bought from. */
export async function reorderSuggestions(settings: ReorderSettings = DEFAULT_SETTINGS) {
  const d = today();
  const rows = (
    await db.execute(sql`
    WITH sold AS (
      SELECT l.item_id, sum(l.qty - l.returned_qty)::int AS qty
      FROM invoice_lines l JOIN sales_invoices i ON i.id = l.invoice_id
      WHERE i.status = 'submitted' AND i.date > ${d}::date - ${settings.windowDays}::int AND i.date <= ${d}::date
      GROUP BY l.item_id),
    stock AS (SELECT item_id, sum(qty)::int AS qty FROM stock_balances GROUP BY item_id),
    ordered AS (
      SELECT l.item_id,
        coalesce(sum(greatest(l.qty - l.received_qty, 0)) FILTER (WHERE p.status = 'submitted' AND NOT p.closed), 0)::int AS on_order,
        coalesce(sum(l.qty + l.free_qty) FILTER (WHERE p.status = 'draft'), 0)::int AS in_draft
      FROM po_lines l JOIN purchase_orders p ON p.id = l.po_id GROUP BY l.item_id),
    last_buy AS (
      SELECT DISTINCT ON (x.item_id) x.item_id, x.supplier_id, x.rate FROM (
        SELECT gl.item_id, g.supplier_id, gl.rate, g.date, g.id, 1 AS src FROM grn_lines gl JOIN grns g ON g.id = gl.grn_id
          WHERE g.status = 'submitted' AND gl.qty > 0
        UNION ALL
        SELECT pl.item_id, p.supplier_id, pl.rate, p.date, p.id, 0 AS src FROM po_lines pl JOIN purchase_orders p ON p.id = pl.po_id
          WHERE p.status <> 'cancelled' AND pl.qty > 0
      ) x ORDER BY x.item_id, x.date DESC, x.src DESC, x.id DESC)
    SELECT it.id, it.code, it.name, it.pcs_per_carton, it.reorder_level, it.buy_rate,
      coalesce(s.qty, 0) AS sold, coalesce(st.qty, 0) AS stock, coalesce(o.on_order, 0) AS on_order, coalesce(o.in_draft, 0) AS in_draft,
      lb.supplier_id, sup.name AS supplier, coalesce(sup.lead_days, 3) AS lead_days, lb.rate AS last_rate
    FROM items it
      LEFT JOIN sold s ON s.item_id = it.id
      LEFT JOIN stock st ON st.item_id = it.id
      LEFT JOIN ordered o ON o.item_id = it.id
      LEFT JOIN last_buy lb ON lb.item_id = it.id
      LEFT JOIN suppliers sup ON sup.id = lb.supplier_id
    WHERE it.active AND (coalesce(s.qty, 0) > 0 OR it.reorder_level > 0)
    ORDER BY it.name`)
  ).rows as Row[];

  const groups = new Map<string, ReorderGroup>();
  let checked = 0;
  for (const r of rows) {
    checked++;
    const facts: ItemFacts = {
      sold: n(r.sold),
      stock: n(r.stock),
      onOrder: n(r.on_order),
      inDraft: n(r.in_draft),
      reorderLevel: n(r.reorder_level),
      pcsPerCarton: n(r.pcs_per_carton) || 1,
      leadDays: n(r.lead_days),
    };
    const s = suggestFor(facts, settings);
    if (!s) continue;
    const supplierId = r.supplier_id === null ? null : Number(r.supplier_id);
    const key = supplierId === null ? "none" : String(supplierId);
    if (!groups.has(key)) {
      groups.set(key, {
        supplierId,
        supplier: supplierId === null ? "No supplier yet" : String(r.supplier),
        leadDays: facts.leadDays,
        lines: [],
        total: 0,
      });
    }
    const rate = r.last_rate === null ? n(r.buy_rate) : n(r.last_rate);
    const g = groups.get(key)!;
    g.lines.push({
      itemId: Number(r.id),
      code: String(r.code),
      name: String(r.name),
      ppc: facts.pcsPerCarton,
      rate,
      stock: facts.stock,
      onOrder: facts.onOrder,
      inDraft: facts.inDraft,
      sold: facts.sold,
      reorderLevel: facts.reorderLevel,
      ...s,
    });
    g.total += s.qty * rate;
  }

  const rank: Record<Urgency, number> = { out: 0, before_arrival: 1, low: 2 };
  const list = [...groups.values()];
  for (const g of list) g.lines.sort((a, b) => rank[a.urgency] - rank[b.urgency] || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || a.name.localeCompare(b.name));
  // Suppliers with the most urgent items first; "No supplier yet" last.
  list.sort((a, b) => (a.supplierId === null ? 1 : 0) - (b.supplierId === null ? 1 : 0) || rank[a.lines[0].urgency] - rank[b.lines[0].urgency] || b.total - a.total);
  const lines = list.flatMap((g) => g.lines);
  return {
    settings,
    groups: list,
    checked,
    count: lines.length,
    urgent: lines.filter((l) => l.urgency !== "low").length,
    total: list.reduce((s, g) => s + g.total, 0),
  };
}

/** How many items need ordering right now (for the dashboard). */
export async function reorderCount() {
  const r = await reorderSuggestions();
  return { count: r.count, urgent: r.urgent };
}

const draftInput = z.object({
  supplierId: z.coerce.number().int().positive("Pick a supplier"),
  warehouseId: z.coerce.number().int().positive("Pick where the goods should arrive"),
  lines: z
    .array(z.object({ itemId: z.coerce.number().int().positive(), qty: z.coerce.number().int().min(0), rate: z.coerce.number().min(0) }))
    .min(1, "Tick at least one item"),
});

/** Turn the ticked suggestions for one supplier into a DRAFT purchase order. */
export async function createReorderDraft(input: unknown) {
  const v = draftInput.parse(input);
  const lines = v.lines.filter((l) => l.qty > 0);
  if (!lines.length) throw new DomainError("Every quantity is 0. Enter how much to order.");
  return createPurchaseOrder({
    supplierId: v.supplierId,
    warehouseId: v.warehouseId,
    date: today(),
    remarks: "Made by Smart reorder. Check the quantities, then confirm.",
    lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: l.rate, freeQty: 0 })),
  });
}
