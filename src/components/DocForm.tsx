"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlertIcon, Loader2Icon, PlusIcon, XIcon } from "lucide-react";
import { Fragment, useCallback, useMemo, useState, useTransition, type ReactNode } from "react";
import { createDocAction, receivePurchaseOrderAction } from "@/app/actions";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/lib/toast";
import { createRepOrderAction } from "@/app/rep-actions";
import { DOC_META, docHref, fmtMoney, fmtQty, rateLabel, type DocKind } from "@/lib/docs-meta";
import type { FormOptions, Prefill } from "@/server/queries";
import {
  calcHeader,
  calcLine,
  defaultValue,
  extraFree,
  fieldApplies,
  fieldColKey,
  fmtValue,
  headerFields,
  isFieldDocKind,
  lineFields,
  resolveColumns,
  type CustomValues,
  type DocField,
  type DocLayout,
  type LineCalc,
} from "@/lib/doc-fields";
import { PendingAttachments, uploadFiles } from "./Attachments";
import { MasterForm } from "./MasterForm";
import { ColumnsButton } from "./ColumnsManager";
import { ExpiryInput } from "./ExpiryInput";
import { fmtExpiry } from "@/lib/expiry";
import { Modal } from "./Modal";
import { locReady, locStale, OrderLocation, readGps, type OrderLoc } from "./OrderLocation";
import { cn } from "@/lib/utils";

type LineMode = "items" | "grn" | "bill" | "return" | "transfer" | "adjust" | null;

type Line = {
  key: number;
  itemId: string;
  ctn: string;
  pcs: string;
  rate: string;
  rejected: string;
  /** Free pieces from a supplier scheme (PO / GRN). */
  /** Free goods (supplier scheme): cartons + loose pieces, like the paid qty. */
  freeCtn: string;
  free: string;
  /** extra = free on top of the qty; included = qty already contains the free pieces (pay for qty - free). */
  freeMode: "extra" | "included";
  batchNo: string;
  expiry: string;
  /** Sales: the batch to sell from. "" = the soonest-expiring batch in stock (see lineBatch). */
  batchId: string;
  /** Sales: free pieces, discount %, sale tax %, AWH %. (`rate` holds the T.P per piece.) */
  bonus: string;
  disc: string;
  tax: string;
  awh: string;
  sourceId: number | null;
  maxQty: number | null;
  condition: "good" | "damaged";
  dir: "add" | "remove";
  /** GRN: the supplier this line came from. "" = the receipt supplier. */
  supplierId: string;
  /** Custom column values, by field id. */
  custom: Record<string, string | boolean>;
};

const CFG: Record<DocKind, { lines: LineMode; rate: "sell" | "buy" | null; fixed: boolean }> = {
  sales_order: { lines: "items", rate: "sell", fixed: false },
  sales_invoice: { lines: "items", rate: "sell", fixed: false },
  sales_return: { lines: "return", rate: null, fixed: true },
  receipt: { lines: null, rate: null, fixed: true },
  purchase_order: { lines: "items", rate: "buy", fixed: false },
  grn: { lines: "grn", rate: "buy", fixed: false },
  purchase_bill: { lines: "bill", rate: null, fixed: true },
  supplier_payment: { lines: null, rate: null, fixed: true },
  stock_transfer: { lines: "transfer", rate: null, fixed: false },
  stock_adjustment: { lines: "adjust", rate: null, fixed: false },
};

/** Sentinel <option> value that opens the "add new" popup instead of selecting. */
const ADD = "__add__";

type QuickKind = "customers" | "suppliers" | "salespersons" | "warehouses" | "items";
const QUICK: Record<QuickKind, { title: string; option: string }> = {
  customers: { title: "New customer (shop)", option: "+ Add new customer…" },
  suppliers: { title: "New supplier", option: "+ Add new supplier…" },
  salespersons: { title: "New salesperson", option: "+ Add new salesperson…" },
  warehouses: { title: "New warehouse", option: "+ Add new warehouse…" },
  items: { title: "New item", option: "+ Add new item…" },
};

type Lists = Omit<FormOptions, "stock" | "batches" | "customerTypes" | "allBatches">;
type ItemOpt = Lists["items"][number];
type CustomerOpt = Lists["customers"][number];

const num = (v: unknown) => Number(v ?? 0) || 0;

/** Server row (camelCase, from Drizzle) → the option shape the form uses. */
function toOption(kind: QuickKind, r: Record<string, unknown>) {
  const id = Number(r.id);
  const name = String(r.name ?? "");
  switch (kind) {
    case "items":
      return {
        id,
        name,
        code: String(r.code ?? ""),
        generic_name: r.genericName ? String(r.genericName) : null,
        sales_tax_pct: num(r.salesTaxPct),
        pcs_per_carton: num(r.pcsPerCarton) || 1,
        has_batch: Boolean(r.hasBatch),
        buy_rate: num(r.buyRate),
        sell_rate: num(r.sellRate),
        supplier_id: r.supplierId ? Number(r.supplierId) : null,
      } satisfies ItemOpt;
    case "customers":
      return {
        id,
        name,
        awh_pct: num(r.awhPct),
        customer_type: r.customerType ? String(r.customerType) : null,
        salesperson_id: r.salespersonId ? Number(r.salespersonId) : null,
        credit_limit: r.creditLimit === null || r.creditLimit === undefined ? null : num(r.creditLimit),
        credit_days: num(r.creditDays),
        balance: 0,
      } satisfies CustomerOpt;
    case "warehouses":
      return { id, name, kind: String(r.kind ?? "godown") };
    default:
      return { id, name };
  }
}

const byName = <T extends { name: string }>(xs: T[]) => [...xs].sort((a, b) => a.name.localeCompare(b.name));

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

let keySeq = 1;
const blankLine = (): Line => ({
  key: keySeq++,
  itemId: "",
  ctn: "",
  pcs: "",
  rate: "",
  rejected: "",
  freeCtn: "",
  free: "",
  freeMode: "extra",
  batchNo: "",
  expiry: "",
  batchId: "",
  bonus: "",
  disc: "",
  tax: "",
  awh: "",
  sourceId: null,
  maxQty: null,
  condition: "good",
  dir: "add",
  supplierId: "",
  custom: {},
});

/** Field value as the form holds it (inputs are strings, Yes/No is a boolean). */
const formValue = (v: unknown): string | boolean => (typeof v === "boolean" ? v : v === null || v === undefined ? "" : String(v));

export function DocForm({
  kind,
  options,
  prefill,
  defaults,
  rep = false,
  setup,
}: {
  /** Custom columns and column layout of this document type. */
  setup?: { fields: DocField[]; layout: DocLayout | null };
  /** Salesperson mode: own shops only, fixed prices, no warehouse / salesperson / attachments, books straight away. */
  rep?: boolean;
  kind: DocKind;
  options: FormOptions;
  prefill: Prefill | null;
  /** Starting values from the URL, e.g. ?customer=5 from the customer ledger. */
  defaults?: { customerId?: string; supplierId?: string; /** Lines to start with, e.g. a purchase order for stock a sales order is short of. */ lines?: { itemId: string; qty: number }[] };
}) {
  const router = useRouter();
  const cfg = CFG[kind];
  const meta = DOC_META[kind];
  const allFields = useMemo(() => setup?.fields ?? [], [setup?.fields]);
  const lf = useMemo(() => lineFields(kind, allFields), [kind, allFields]);
  const hf = useMemo(() => headerFields(kind, allFields), [kind, allFields]);
  const lineDefaults = useMemo(
    () => Object.fromEntries(lf.filter((x) => x.type !== "formula").map((x) => [String(x.id), formValue(defaultValue(x))])),
    [lf],
  );
  const fresh = (): Line => ({ ...blankLine(), custom: { ...lineDefaults } });
  /** Keep only this document's fields from carried values, over the defaults. */
  const customFrom = (src: unknown): Line["custom"] => {
    const v = (src && typeof src === "object" ? src : {}) as Record<string, unknown>;
    const out: Line["custom"] = { ...lineDefaults };
    for (const x of lf) if (x.type !== "formula" && String(x.id) in v) out[String(x.id)] = formValue(v[String(x.id)]);
    return out;
  };

  // Local copy of the pick-lists so records added from the popup show up immediately.
  const [lists, setLists] = useState<Lists>(() => ({
    items: options.items,
    customers: options.customers,
    suppliers: options.suppliers,
    warehouses: options.warehouses,
    salespersons: options.salespersons,
    territories: options.territories,
  }));
  const itemById = useMemo(() => new Map(lists.items.map((i) => [String(i.id), i])), [lists.items]);
  const ppc = (itemId: string) => itemById.get(itemId)?.pcs_per_carton ?? 1;

  const firstGodown = lists.warehouses.find((w) => w.kind === "godown") ?? lists.warehouses[0];
  const ph = (prefill?.header ?? {}) as Record<string, unknown>;
  const [head, setHead] = useState<Record<string, string>>(() => {
    const h: Record<string, string> = {
      date: localToday(),
      warehouseId: String(ph.warehouseId ?? firstGodown?.id ?? ""),
      fromWarehouseId: String(firstGodown?.id ?? ""),
      toWarehouseId: String(lists.warehouses.find((w) => w.id !== firstGodown?.id)?.id ?? ""),
      customerId: ph.customerId ? String(ph.customerId) : (defaults?.customerId ?? ""),
      supplierId: ph.supplierId ? String(ph.supplierId) : (defaults?.supplierId ?? ""),
      salespersonId: ph.salespersonId
        ? String(ph.salespersonId)
        : String(options.customers.find((c) => String(c.id) === defaults?.customerId)?.salesperson_id ?? ""),
      amount: ph.collected ? String(ph.collected) : ph.amount ? String(ph.amount) : "",
      method: ph.method ? String(ph.method) : "cash",
      reference: ph.reference ? String(ph.reference) : "",
      reason: kind === "stock_adjustment" ? "count" : "unsold",
      // Sales invoice: how the shop pays for this delivery. Cash-only shops (limit 0) default to paid.
      payMode:
        options.customers.find((c) => String(c.id) === String(ph.customerId ?? defaults?.customerId ?? ""))?.credit_limit === 0 ? "full" : "credit",
      paidAmount: "",
      paidMethod: "cash",
      paidReference: "",
    };
    return h;
  });
  const set = (k: string, v: string) => setHead((h) => ({ ...h, [k]: v }));
  /** Custom header columns. */
  const [hcustom, setHcustom] = useState<Record<string, string | boolean>>(() => {
    const carried = (ph.custom ?? {}) as Record<string, unknown>;
    return Object.fromEntries(hf.filter((x) => x.type !== "formula").map((x) => [String(x.id), formValue(String(x.id) in carried ? carried[String(x.id)] : defaultValue(x))]));
  });

  const [lines, setLines] = useState<Line[]>(() => {
    if (prefill?.lines.length) {
      return (prefill.lines as Record<string, unknown>[]).map((l) => {
        const itemId = String(l.item_id);
        const p = itemById.get(itemId)?.pcs_per_carton ?? 1;
        const q = Number(l.qty ?? 0);
        return {
          ...fresh(),
          itemId,
          ctn: p > 1 ? String(Math.floor(q / p) || "") : "",
          pcs: p > 1 ? String(q % p || "") : String(q || ""),
          rate: String(Number(l.tp ?? l.rate ?? 0)),
          batchId: l.batch_id ? String(l.batch_id) : "",
          // Free pieces from "Free qty" columns come back through those columns.
          bonus: Number(l.bonus_qty) - extraFree(lf, l.custom as CustomValues) > 0 ? String(Number(l.bonus_qty) - extraFree(lf, l.custom as CustomValues)) : "",
          custom: customFrom(l.custom),
          disc: Number(l.disc_pct) ? String(Number(l.disc_pct)) : "",
          tax: Number(l.tax_pct) ? String(Number(l.tax_pct)) : "",
          awh: Number(l.awh_pct) ? String(Number(l.awh_pct)) : "",
          sourceId: Number(l.po_line_id ?? l.grn_line_id ?? l.so_line_id ?? l.invoice_line_id),
          // GRN: an item with its own supplier starts on that supplier.
          supplierId: (() => {
            const sid = kind === "grn" ? itemById.get(itemId)?.supplier_id : null;
            return sid && String(sid) !== String(ph.supplierId ?? "") ? String(sid) : "";
          })(),
          maxQty: l.max_qty !== undefined ? Number(l.max_qty) : null,
          ...(() => {
            const f = Math.max(0, Number(l.free_qty ?? 0) - extraFree(lf, l.custom as CustomValues));
            return { freeCtn: p > 1 ? String(Math.floor(f / p) || "") : "", free: p > 1 ? String(f % p || "") : String(f || "") };
          })(),
        };
      });
    }
    if (cfg.lines && defaults?.lines?.length) {
      const start = defaults.lines.filter((d) => itemById.has(d.itemId) && d.qty > 0);
      if (start.length)
        return start.map((d) => {
          const it = itemById.get(d.itemId)!;
          const p = it.pcs_per_carton || 1;
          const rate = cfg.rate === "sell" ? it.sell_rate : cfg.rate === "buy" ? it.buy_rate : 0;
          return {
            ...fresh(),
            itemId: d.itemId,
            ctn: p > 1 ? String(Math.floor(d.qty / p) || "") : "",
            pcs: p > 1 ? String(d.qty % p || "") : String(d.qty),
            rate: rate ? String(rate) : "",
          };
        });
    }
    return cfg.lines ? [fresh()] : [];
  });
  const patch = (key: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  const qtyOf = (l: Line) => (Number(l.ctn) || 0) * ppc(l.itemId) + (Number(l.pcs) || 0);
  // Supplier schemes (PO / GRN): free pieces are either extra on top of the qty, or included in it.
  const hasFree = kind === "purchase_order" || kind === "grn";
  const freeOf = (l: Line) => (hasFree ? (Number(l.freeCtn) || 0) * ppc(l.itemId) + (Number(l.free) || 0) : 0);
  /** Qty as "2 ctn + 3 pcs" for the line's item. */
  const qtyText = (l: Line, n: number) => fmtQty(n, ppc(l.itemId));
  const freeTooMany = (l: Line) => hasFree && l.freeMode === "included" && freeOf(l) > qtyOf(l);
  /** Pieces you pay for. */
  const paidOf = (l: Line) => (hasFree && l.freeMode === "included" ? Math.max(0, qtyOf(l) - freeOf(l)) : qtyOf(l));
  /** Pieces that go into stock. */
  const stockOf = (l: Line) => paidOf(l) + freeOf(l) + (hasFree ? extraFree(lf, l.custom) : 0);
  const isSale = kind === "sales_order" || kind === "sales_invoice";
  /** Sales line money: T.P − Disc % = Net Rate; + Sale Tax + AWH = Net Amount (see lib/pricing). */
  /** Purchases: supplier's discount % on the buying rate. */
  const hasDisc = kind === "purchase_order" || kind === "grn" || kind === "purchase_bill";
  const discOf = (l: Line) => (hasDisc ? Math.min(100, Number(l.disc) || 0) : 0);
  const ctype = isSale ? (lists.customers.find((c) => String(c.id) === head.customerId)?.customer_type ?? null) : undefined;
  /** Line money with the custom columns (same sums as the server: lib/doc-fields). */
  const calcOf = (l: Line): LineCalc =>
    isSale
      ? calcLine(
          { qty: qtyOf(l), rate: Number(l.rate) || 0, discPct: Number(l.disc) || 0, taxPct: Number(l.tax) || 0, awhPct: Number(l.awh) || 0, bonus: Number(l.bonus) || 0, sales: true },
          lf,
          l.custom,
          { customerType: ctype },
        )
      : calcLine({ qty: paidOf(l), rate: Number(l.rate) || 0, discPct: discOf(l), sales: false }, lf, l.custom);
  const moneyKind = isSale || hasDisc;
  const amountOf = (l: Line) => (moneyKind ? calcOf(l).amount : paidOf(l) * (Number(l.rate) || 0));
  /** Extra free pieces from "Free qty" columns. */
  const freeExtraOf = (l: Line) => extraFree(lf, l.custom, ctype);
  /** Pieces that leave stock: sales also ship the bonus. */
  const outOf = (l: Line) => qtyOf(l) + (isSale ? (Number(l.bonus) || 0) + freeExtraOf(l) : 0);
  const subtotal = lines.reduce((s, l) => s + (l.itemId ? amountOf(l) : 0), 0);
  const headCalc = calcHeader(
    subtotal,
    lines.reduce((s, l) => s + (l.itemId ? qtyOf(l) : 0), 0),
    hf,
    hcustom,
    { customerType: ctype },
  );
  const total = headCalc.total;
  // Sales invoice: always "Pending" when made, even for a cash-only shop. The delivery man collects on delivery and the
  // office books the receipt then, so nothing is paid here.
  const paidNow = 0;
  const onCredit = Math.max(0, total - paidNow);

  const stockWh = kind === "stock_transfer" ? head.fromWarehouseId : head.warehouseId;
  const available = (itemId: string) =>
    options.stock.find((s) => String(s.item_id) === itemId && String(s.warehouse_id) === stockWh)?.qty ?? 0;
  /** Batches of an item with stock in the selling warehouse, soonest expiry first. */
  const batchesOf = (itemId: string) => options.batches.filter((b) => String(b.item_id) === itemId && String(b.warehouse_id) === stockWh);
  const isExpired = (b: { days_left: number | null }) => b.days_left !== null && b.days_left < 0;
  /** Sales lines can pick a batch; stock then means that batch only. */
  const picksBatch = kind === "sales_order" || kind === "sales_invoice";
  /** The batch a sales line sells from: the one picked, else the soonest-expiring one in stock here. */
  const lineBatch = (l: Line) => {
    if (!picksBatch || !itemById.get(l.itemId)?.has_batch) return "";
    return l.batchId || String(batchesOf(l.itemId).find((b) => !isExpired(b))?.id ?? "");
  };
  const availableFor = (l: Line) => {
    const b = lineBatch(l);
    return b ? (batchesOf(l.itemId).find((x) => String(x.id) === b)?.qty ?? 0) : available(l.itemId);
  };
  /** "+ Another batch": a new line for the same item right below, to sell from a second batch. */
  const splitLine = (l: Line) =>
    setLines((ls) => {
      const i = ls.findIndex((x) => x.key === l.key);
      const taken = new Set(ls.filter((x) => x.itemId === l.itemId).map(lineBatch));
      const next = batchesOf(l.itemId).find((b) => !isExpired(b) && !taken.has(String(b.id)));
      const line: Line = { ...fresh(), itemId: l.itemId, rate: l.rate, batchId: next ? String(next.id) : "" };
      return [...ls.slice(0, i + 1), line, ...ls.slice(i + 1)];
    });

  /** Goods leave (or are promised) here, so the quantity must be in stock. */
  // A sales order may be booked without enough stock: it is confirmed, and the invoice waits until stock arrives.
  const checksStock = !rep && (kind === "sales_invoice" || kind === "stock_transfer");
  const lacksStock = (l: Line) => checksStock && !!l.itemId && outOf(l) > availableFor(l);
  /** Sales lines short of stock: pieces still missing, for "Add stock" → a purchase order. */
  const restock = isSale && !rep;
  const missingOf = (l: Line) => (l.itemId ? Math.max(0, outOf(l) - Math.max(0, availableFor(l))) : 0);
  const restockHref = (ls: Line[]) => {
    const need = new Map<string, number>();
    for (const l of ls) if (missingOf(l) > 0) need.set(l.itemId, (need.get(l.itemId) ?? 0) + missingOf(l));
    return need.size ? `/docs/purchase_order/new?add=${[...need].map(([id, q]) => `${id}:${q}`).join(",")}` : null;
  };
  const restockAll = restock ? restockHref(lines) : null;
  const setItem = (key: number, it: ItemOpt | undefined, prevRate: string) => {
    const rate = cfg.rate === "sell" ? it?.sell_rate : cfg.rate === "buy" ? it?.buy_rate : 0;
    const awh = lists.customers.find((c) => String(c.id) === head.customerId)?.awh_pct ?? 0;
    patch(key, {
      itemId: it ? String(it.id) : "",
      rate: rate ? String(rate) : prevRate,
      batchId: "",
      tax: it?.sales_tax_pct ? String(it.sales_tax_pct) : "",
      awh: awh ? String(awh) : "",
      // GRN: an item with its own supplier starts on that supplier.
      ...(kind === "grn" && { supplierId: it?.supplier_id && String(it.supplier_id) !== head.supplierId ? String(it.supplier_id) : "" }),
    });
  };

  const pickCustomer = (c: CustomerOpt | undefined, id: string) => {
    // AWH % follows the shop.
    if (isSale) setLines((ls) => ls.map((l) => (l.itemId ? { ...l, awh: c?.awh_pct ? String(c.awh_pct) : "" } : l)));
    return setHead((h) => ({
      ...h,
      customerId: id,
      salespersonId: c?.salesperson_id ? String(c.salesperson_id) : h.salespersonId,
      // Cash-only shop: start with "Paid in full now". Any other shop: nothing paid yet (the delivery man records payment).
      payMode: "credit",
    }));
  };

  // ───── quick-add popup ─────
  const [quick, setQuick] = useState<{
    kind: QuickKind;
    pick: (opt: Record<string, unknown>) => void;
    initial?: Record<string, unknown>;
    title?: string;
  } | null>(null);
  const closeQuick = useCallback(() => setQuick(null), []);
  const onQuickSaved = (row: Record<string, unknown>) => {
    if (!quick) return;
    const opt = toOption(quick.kind, row);
    setLists((ls) => ({ ...ls, [quick.kind]: byName([...(ls[quick.kind] as { name: string }[]), opt]) }));
    quick.pick(opt);
    setQuick(null);
  };
  /** onChange for a select that has an "+ Add new…" entry. */
  const withAdd =
    (qk: QuickKind, onValue: (v: string) => void, pick: (opt: Record<string, unknown>) => void, preset?: { initial: Record<string, unknown>; title: string }) =>
    (v: string) =>
      v === ADD ? setQuick({ kind: qk, pick, ...preset }) : onValue(v);

  // ───── build the payload expected by the server schemas ─────
  function payload(): unknown {
    const used = lines.filter((l) => l.itemId);
    const base = { date: head.date, remarks: head.remarks || null };
    switch (kind) {
      case "sales_order":
      case "sales_invoice":
        return {
          ...base,
          ...(kind === "sales_invoice" && {
            paidNow,
            paidMethod: head.paidMethod,
            paidReference: head.paidReference || null,
          }),
          customerId: head.customerId,
          salespersonId: head.salespersonId || null,
          warehouseId: head.warehouseId,
          soId: ph.soId ?? null,
          // A short line left on the default batch is saved without one, so billing later takes whatever batch has stock then.
          lines: used.map((l) => ({
            soLineId: l.sourceId,
            itemId: l.itemId,
            batchId: l.batchId || (outOf(l) <= availableFor(l) ? lineBatch(l) : "") || null,
            qty: qtyOf(l),
            tp: l.rate || 0,
            discPct: Number(l.disc) || 0,
            taxPct: Number(l.tax) || 0,
            awhPct: Number(l.awh) || 0,
            bonusQty: Number(l.bonus) || 0,
            ...(rep ? {} : { custom: l.custom }),
          })),
          ...(rep ? {} : { custom: hcustom, requireFields: true }),
        };
      case "purchase_order":
        return {
          ...base,
          supplierId: head.supplierId,
          warehouseId: head.warehouseId,
          ...(receive ? { supplierRef: head.supplierRef || null } : {}),
          lines: used.map((l) => ({
            itemId: l.itemId,
            qty: paidOf(l),
            freeQty: freeOf(l),
            rate: l.rate || 0,
            discPct: discOf(l),
            custom: l.custom,
            ...(receive ? { rejectedQty: Number(l.rejected) || 0, batchNo: l.batchNo || null, expiryDate: l.expiry || null } : {}),
          })),
          custom: hcustom,
          requireFields: true,
        };
      case "grn":
        return {
          ...base,
          supplierId: head.supplierId,
          warehouseId: head.warehouseId,
          poId: ph.poId ?? null,
          supplierRef: head.supplierRef || null,
          lines: used.map((l) => ({
            poLineId: l.sourceId,
            itemId: l.itemId,
            qty: paidOf(l),
            rejectedQty: Number(l.rejected) || 0,
            freeQty: freeOf(l),
            rate: l.rate || 0,
            discPct: discOf(l),
            batchNo: l.batchNo || null,
            expiryDate: l.expiry || null,
            custom: l.custom,
            supplierId: (showSupplierCol && l.supplierId) || null,
          })),
          custom: hcustom,
          requireFields: true,
        };
      case "purchase_bill":
        return {
          ...base,
          supplierId: head.supplierId,
          grnId: ph.grnId,
          supplierBillNo: head.supplierBillNo || null,
          dueDate: head.dueDate || null,
          lines: used.map((l) => ({ grnLineId: l.sourceId, qty: qtyOf(l), rate: l.rate || 0, discPct: discOf(l), custom: l.custom })),
          custom: hcustom,
          requireFields: true,
        };
      case "sales_return":
        return {
          ...base,
          invoiceId: ph.invoiceId,
          warehouseId: head.warehouseId,
          reason: head.reason,
          lines: used.map((l) => ({ invoiceLineId: l.sourceId, qty: qtyOf(l), condition: l.condition })),
        };
      case "receipt":
        return {
          ...base,
          customerId: head.customerId,
          salespersonId: head.salespersonId || null,
          amount: head.amount,
          method: head.method,
          reference: head.reference || null,
          allocations: ph.invoiceId ? [{ invoiceId: ph.invoiceId, amount: Math.min(Number(head.amount), Number(ph.amount)) }] : [],
        };
      case "supplier_payment":
        return {
          ...base,
          supplierId: head.supplierId,
          amount: head.amount,
          method: head.method,
          reference: head.reference || null,
          allocations: ph.billId ? [{ billId: ph.billId, amount: Math.min(Number(head.amount), Number(ph.amount)) }] : [],
        };
      case "stock_transfer":
        return { ...base, fromWarehouseId: head.fromWarehouseId, toWarehouseId: head.toWarehouseId, lines: used.map((l) => ({ itemId: l.itemId, qty: qtyOf(l) })) };
      case "stock_adjustment":
        return {
          ...base,
          warehouseId: head.warehouseId,
          reason: head.reason,
          lines: used.map((l) => ({
            itemId: l.itemId,
            qtyChange: (l.dir === "remove" ? -1 : 1) * qtyOf(l),
            rate: l.dir === "add" ? l.rate || 0 : 0,
            batchNo: l.dir === "add" ? l.batchNo || null : null,
            expiryDate: l.dir === "add" ? l.expiry || null : null,
          })),
        };
    }
  }

  const [files, setFiles] = useState<File[]>([]);
  /** Purchase order: "Receive goods" also makes the goods receipt, so the GRN fields (rejected, batch, expiry) show. */
  const [receive, setReceive] = useState(false);
  const recv = kind === "grn" || (kind === "purchase_order" && receive);
  /** Salesperson orders: where the order is taken (phone GPS, or typed). */
  const [loc, setLoc] = useState<OrderLoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [pending, start] = useTransition();
  /** GRN: batch-tracked items must have a batch no. and expiry before saving. */
  const batchMissing = (l: Line) => {
    if (!recv || !itemById.get(l.itemId)?.has_batch || stockOf(l) <= 0) return { no: false, exp: false };
    return { no: !l.batchNo.trim(), exp: !l.expiry };
  };
  /** Shows the error inline (above the action bar) and as a toast. */
  const fail = (msg: string) => {
    setError(msg);
    toast.error(msg);
  };
  const save = (submit: boolean) =>
    start(async () => {
      setError(null);
      setTried(true);
      const noBatch = lines.filter((l) => l.itemId && (batchMissing(l).no || batchMissing(l).exp));
      if (noBatch.length)
        return fail(
          `Enter the batch no. and expiry date for: ${noBatch.map((l) => itemById.get(l.itemId)?.name).join(", ")}. These items are batch tracked (copy it from the carton).`,
        );
      const req = rep ? [] : missingRequired();
      if (req.length) return fail(`Fill in: ${req.slice(0, 5).join(", ")}${req.length > 5 ? ` +${req.length - 5} more` : ""}`);
      const bad = lines.find((l) => l.itemId && freeTooMany(l));
      if (bad) return fail(`${itemById.get(bad.itemId)?.name ?? "An item"}: free (${qtyText(bad, freeOf(bad))}) can't be more than the total qty (${qtyText(bad, qtyOf(bad))}) when they are included.`);
      if (rep) {
        if (!locReady(loc)) return fail(loc?.type === "manual" ? "Type the location." : "Add the location: tap “Current location” or “Other”.");
        let location = loc!;
        // The reading must be fresh when the order is sent: read it again if it is getting old.
        if (locStale(location)) {
          try {
            location = { type: "gps", ...(await readGps()) };
            setLoc(location);
          } catch {
            setLoc(null);
            return fail("The location is too old. Tap “Current location” again.");
          }
        }
        const r = await createRepOrderAction({ ...(payload() as Record<string, unknown>), location });
        if (!r.ok) return fail(r.error);
        toast.success("Order placed");
        return router.push(`/rep/orders/${r.id}?placed=1`);
      }
      // Purchase order + "Receive goods": the result is the goods receipt.
      const made: DocKind = kind === "purchase_order" && receive ? "grn" : kind;
      const res = made === "grn" && kind === "purchase_order" ? await receivePurchaseOrderAction(payload()) : await createDocAction(kind, payload(), submit);
      if (!res.ok && !res.id) return fail(res.error);
      // GRN split by supplier: several receipts at once; the proof files go on each.
      if (res.ok && res.ids && res.ids.length > 1) {
        const failedAll = files.length ? (await Promise.all(res.ids.map((id) => uploadFiles("grn", id, files)))).flat() : [];
        if (failedAll.length) toast.error(`Saved, but some files did not upload: ${[...new Set(failedAll)].join("; ")}`);
        else toast.success(`${res.ids.length} goods receipts ${submit ? "saved & confirmed" : "saved as draft"}`);
        return router.push(docHref("grn"));
      }
      // The document exists now (submitted, or saved as draft): attach the proof files to it.
      const failed = res.id && files.length ? await uploadFiles(made, res.id, files) : [];
      const msgs = [...(!res.ok ? [res.error] : res.warning ? [res.warning] : []), ...(failed.length ? [`Saved, but some files did not upload: ${failed.join("; ")}`] : [])];
      // With ?err= the document page shows it as a warning toast (Flash); otherwise confirm here.
      if (!msgs.length) toast.success(made !== kind ? "Order confirmed & goods received" : submit ? `${meta.title} saved & confirmed` : `${meta.title} saved as draft`);
      router.push(msgs.length ? `${docHref(made, res.id!)}?err=${encodeURIComponent(msgs.join(" "))}` : docHref(made, res.id!));
    });

  // ───── render helpers ─────
  const fromSource = !!prefill;
  const showRate = cfg.lines === "items" || cfg.lines === "grn" || cfg.lines === "bill";
  // PO: batch no. / expiry are only known when the goods arrive, so just say where they go.
  const poBatchCol = kind === "purchase_order" && !receive && lines.some((l) => itemById.get(l.itemId)?.has_batch);

  const whSelect = (k: string, label: string) => {
    const opts = lists.warehouses;
    return (
      <div>
        <label className="label">{label ? `${label} warehouse *` : "Warehouse *"}</label>
        <select
          className="input"
          value={head[k]}
          onChange={(e) =>
            withAdd(
              "warehouses",
              (v) => set(k, v),
              (o) => set(k, String(o.id)),
              { initial: {}, title: "New warehouse" },
            )(e.target.value)
          }
        >
          <option value="">{opts.length ? "Select warehouse…" : "No warehouses yet"}</option>
          {!rep && <option value={ADD}>+ Add new warehouse…</option>}
          {opts.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      </div>
    );
  };

  const customer = lists.customers.find((c) => String(c.id) === head.customerId);
  const showCredit = customer && (kind === "sales_order" || kind === "sales_invoice" || kind === "receipt");
  const exposureAfter = customer ? customer.balance + (kind === "sales_order" ? total : kind === "sales_invoice" ? onCredit : 0) : 0;
  const noStock = lines.some(lacksStock);
  /** Sales order with short lines: allowed, but it won't be invoiced until stock arrives. */
  const shortOrder = kind === "sales_order" && lines.some((l) => !!l.itemId && outOf(l) > availableFor(l));
  const cashOnlyOrder = kind === "sales_order" && customer?.credit_limit === 0;
  const overLimit = customer && customer.credit_limit !== null && exposureAfter > customer.credit_limit && !cashOnlyOrder;

  const usedLines = lines.filter((l) => l.itemId && qtyOf(l) + freeOf(l) > 0);
  const totalPcs = usedLines.reduce((s, l) => s + paidOf(l), 0);
  const totalFree = usedLines.reduce((s, l) => s + freeOf(l), 0);
  const listHref = rep ? "/rep/orders" : docHref(kind);
  // Purchase order / GRN: "Other" for a one-off seller. It saves to the supplier named "Other" (made on first use).
  const otherPick = kind === "purchase_order" || kind === "grn";
  const otherValue = String(lists.suppliers.find((s) => isOtherSupplier(s.name))?.id ?? "other");
  const supplierOpts = (otherPick ? lists.suppliers.filter((s) => !isOtherSupplier(s.name)) : lists.suppliers).map((s) => (
    <option key={s.id} value={s.id}>
      {s.name}
    </option>
  ));

  // ───── columns: order / names / visibility from the layout, plus custom columns ─────
  const layoutKind = isFieldDocKind(kind) ? kind : null;
  const resolved = layoutKind ? resolveColumns(layoutKind, "screen", setup?.layout, allFields) : [];
  /** GRN: lines can come from different suppliers; each supplier gets its own receipt. */
  const showSupplierCol = kind === "grn" && resolved.some((c) => c.key === "supplier" && c.show);
  const receiptCount = kind === "grn" ? new Set(usedLines.map((l) => (showSupplierCol && l.supplierId) || head.supplierId)).size : 1;
  const renamed = new Map(resolved.filter((c) => c.label !== (c.builtin?.label ?? c.field?.label)).map((c) => [c.key, c.label]));
  const shownLineFields = rep ? [] : resolved.filter((c) => c.show && c.field).map((c) => c.field!);
  const colOrder = layoutKind
    ? ["#", ...resolved.filter((c) => c.show && (!c.field || !rep)).map((c) => c.key), "remove"]
    : ["#", "item", "dir", "ctn", "pcs", "rate", "batch", "condition", "qty", "amount", "remove"];
  /**
   * Sales price sits in one column: Net Rate by default (T.P shows 0); once a line has bonus it moves to T.P
   * (Net Rate shows 0). Only when both columns are on screen; otherwise T.P stays the price box.
   */
  const swapPrice = isSale && colOrder.includes("rate") && colOrder.includes("net_rate");
  const H = (key: string, node: ReactNode, cls?: string) => (renamed.has(key) ? <th className={cls}>{renamed.get(key)}</th> : node);
  const heads: Record<string, ReactNode> = {
    "#": <th className="w-8">#</th>,
    item: H("item", <th className="min-w-56">Item</th>, "min-w-56"),
    supplier: showSupplierCol ? H("supplier", <th className="min-w-48">Supplier</th>, "min-w-48") : null,
    dir: kind === "stock_adjustment" ? <th className="w-32">Add / Remove</th> : null,
    ctn: H("ctn", <th className="w-20 min-w-20">Ctn</th>, "w-20 min-w-20"),
    pcs: H("pcs", <th className="w-20 min-w-20">Pcs</th>, "w-20 min-w-20"),
    free: hasFree
      ? H(
          "free",
          <th className="w-44 min-w-40 whitespace-nowrap">
            Free 🎁 <span className="font-normal text-muted-foreground">ctn + pcs</span>
          </th>,
          "w-44 min-w-40 whitespace-nowrap",
        )
      : null,
    disc: hasDisc || isSale ? H("disc", <th className="w-20 whitespace-nowrap">Disc %</th>, "w-20 whitespace-nowrap") : null,
    rejected: recv ? H("rejected", <th className="w-24 whitespace-nowrap">Rejected pcs</th>, "w-24 whitespace-nowrap") : null,
    batch: isSale
      ? H("batch", <th className="min-w-44">Batch No.</th>, "min-w-44")
      : recv || kind === "stock_adjustment" || poBatchCol
        ? H("batch", <th>Batch / Expiry</th>)
        : null,
    expiry: isSale ? H("expiry", <th className="whitespace-nowrap">Expiry Date</th>, "whitespace-nowrap") : null,
    bonus: isSale ? H("bonus", <th className="w-20 min-w-20">Bonus</th>, "w-20 min-w-20") : null,
    rate: showRate || kind === "stock_adjustment" ? H("rate", <th className="w-28 whitespace-nowrap">{isSale ? "T.P / pc" : rateLabel(kind)}</th>, "w-28 whitespace-nowrap") : null,
    net_rate: isSale ? H("net_rate", <th className="num whitespace-nowrap">Net Rate</th>, "num whitespace-nowrap") : null,
    tax: isSale ? H("tax", <th className="w-20 whitespace-nowrap">Sale Tax %</th>, "w-20 whitespace-nowrap") : null,
    awh: isSale ? H("awh", <th className="w-20 whitespace-nowrap">AWH Tax %</th>, "w-20 whitespace-nowrap") : null,
    condition: kind === "sales_return" ? <th>Condition</th> : null,
    qty: H("qty", <th className="num whitespace-nowrap">{isSale ? "Total Stock" : "Qty"}</th>, "num whitespace-nowrap"),
    amount: showRate ? H("amount", <th className="num whitespace-nowrap">{isSale ? "Net Amount" : "Amount"}</th>, "num whitespace-nowrap") : null,
    remove: !cfg.fixed ? <th className="w-8"></th> : null,
  };
  for (const fl of shownLineFields) heads[fieldColKey(fl.id)] = <th className="whitespace-nowrap">{renamed.get(fieldColKey(fl.id)) ?? fl.label}{fl.required ? " *" : ""}</th>;

  const setCustom = (key: number, id: number, v: string | boolean) =>
    setLines((ls) => ls.map((x) => (x.key === key ? { ...x, custom: { ...x.custom, [String(id)]: v } } : x)));
  /** One custom column cell on a line. */
  const customCell = (l: Line, fl: DocField, lc: LineCalc | null) => {
    const off = !l.itemId || (isSale && !fieldApplies(fl, ctype));
    const missing = tried && fl.required && !off && fl.type !== "bool" && fl.type !== "formula" && !String(l.custom[String(fl.id)] ?? "").trim();
    if (fl.type === "formula") {
      const v = lc?.values[String(fl.id)];
      return <div className="num pt-2 text-sm whitespace-nowrap tabular-nums">{off || v === undefined ? <span className="text-muted-foreground/50">—</span> : fmtValue(fl, v)}</div>;
    }
    const snap = lc?.customs.find((c) => c.id === fl.id);
    return (
      <>
        <FieldInput field={fl} value={l.custom[String(fl.id)] ?? ""} disabled={off} invalid={missing} onChange={(v) => setCustom(l.key, fl.id, v)} />
        {snap && snap.amount !== 0 && fl.type === "percent" && <div className="mt-1 text-right text-xs text-muted-foreground">{fmtMoney(snap.amount)}</div>}
      </>
    );
  };
  /** Required custom columns left empty, as "Label (item)". */
  const missingRequired = () => {
    const out: string[] = [];
    for (const fl of hf) if (fl.required && fl.type !== "bool" && fl.type !== "formula" && (!isSale || fieldApplies(fl, ctype)) && !String(hcustom[String(fl.id)] ?? "").trim()) out.push(fl.label);
    for (const l of lines.filter((x) => x.itemId))
      for (const fl of lf)
        if (fl.required && fl.type !== "bool" && fl.type !== "formula" && (!isSale || fieldApplies(fl, ctype)) && !String(l.custom[String(fl.id)] ?? "").trim())
          out.push(`${fl.label} (${itemById.get(l.itemId)?.name ?? "item"})`);
    return out;
  };

  return (
    <div className="space-y-4 pb-24">
      {/* ───── Details ───── */}
      <section className={SECTION}>
        <SectionHead title="Details" hint={fromSource ? `Filled from ${String(ph.sourceNo)}` : undefined} />
        <div className="grid gap-x-4 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          {meta.party === "customer" && (
            <Fld label="Customer (shop) *">
              <select
                className="input"
                value={head.customerId}
                disabled={fromSource && kind !== "sales_invoice"}
                onChange={(e) =>
                  withAdd(
                    "customers",
                    (v) => pickCustomer(lists.customers.find((c) => String(c.id) === v), v),
                    (o) => pickCustomer(o as CustomerOpt, String(o.id)),
                  )(e.target.value)
                }
              >
                <option value="">Select…</option>
                <option value={ADD}>{rep ? "+ Add new shop…" : QUICK.customers.option}</option>
                {lists.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Fld>
          )}
          {meta.party === "supplier" && (
            <Fld label="Supplier *">
              <select
                className="input"
                value={head.supplierId}
                disabled={fromSource && kind !== "grn"}
                onChange={(e) => withAdd("suppliers", (v) => set("supplierId", v), (o) => set("supplierId", String(o.id)))(e.target.value)}
              >
                <option value="">Select…</option>
                <option value={ADD}>{QUICK.suppliers.option}</option>
                {supplierOpts}
                {otherPick && <option value={otherValue}>Other</option>}
              </select>
            </Fld>
          )}
          {!rep && (kind === "sales_order" || kind === "sales_invoice" || kind === "receipt") && (
            <Fld label={kind === "receipt" ? "Collected by" : "Salesperson"}>
              <select
                className="input"
                value={head.salespersonId}
                onChange={(e) => withAdd("salespersons", (v) => set("salespersonId", v), (o) => set("salespersonId", String(o.id)))(e.target.value)}
              >
                <option value="">—</option>
                {kind !== "receipt" && <option value={ADD}>{QUICK.salespersons.option}</option>}
                {lists.salespersons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Fld>
          )}
          {kind === "stock_transfer" ? (
            <>
              {whSelect("fromWarehouseId", "From")}
              {whSelect("toWarehouseId", "To")}
            </>
          ) : (
            cfg.lines &&
            kind !== "purchase_bill" &&
            whSelect(
              "warehouseId",
              kind === "sales_return" ? "Return into" : kind === "grn" || kind === "purchase_order" ? "Receive into" : kind === "sales_invoice" ? "Deliver from" : kind === "stock_adjustment" ? "Stock at" : "",
            )
          )}
          <Fld label="Date">
            <input type="date" className="input" value={head.date} onChange={(e) => set("date", e.target.value)} />
          </Fld>
          {kind === "purchase_order" && (
            <div className="flex items-end">
              <label className={`flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md border px-3 text-sm font-medium ${receive ? "border-primary/40 bg-primary/5 text-primary" : "bg-muted/30"}`}>
                <Checkbox className="bg-card" checked={receive} onCheckedChange={(c) => setReceive(c === true)} />
                Receive goods
              </label>
            </div>
          )}
          {(kind === "receipt" || kind === "supplier_payment") && (
            <>
              <Fld label="Amount (Rs) *">
                <input className="input text-base font-semibold" inputMode="decimal" placeholder="0" value={head.amount} onChange={(e) => set("amount", e.target.value)} />
              </Fld>
              <Fld label="Method">
                <select className="input" value={head.method} onChange={(e) => set("method", e.target.value)}>
                  <option value="cash">Cash</option>
                  <option value="bank">Bank transfer</option>
                  <option value="cheque">Cheque</option>
                </select>
              </Fld>
              <Fld label="Reference (cheque / txn no.)">
                <input className="input" value={head.reference ?? ""} onChange={(e) => set("reference", e.target.value)} />
              </Fld>
            </>
          )}
          {recv && (
            <Fld label="Supplier delivery challan no.">
              <input className="input" value={head.supplierRef ?? ""} onChange={(e) => set("supplierRef", e.target.value)} />
            </Fld>
          )}
          {kind === "purchase_bill" && (
            <>
              <Fld label="Supplier bill no.">
                <input className="input" value={head.supplierBillNo ?? ""} onChange={(e) => set("supplierBillNo", e.target.value)} />
              </Fld>
              <Fld label="Due date">
                <input type="date" className="input" value={head.dueDate ?? ""} onChange={(e) => set("dueDate", e.target.value)} />
              </Fld>
            </>
          )}
          {kind === "sales_return" && (
            <Fld label="Reason">
              <select className="input" value={head.reason} onChange={(e) => set("reason", e.target.value)}>
                <option value="unsold">Unsold</option>
                <option value="damaged">Damaged</option>
                <option value="expired">Expired</option>
                <option value="wrong_item">Wrong item</option>
                <option value="other">Other</option>
              </select>
            </Fld>
          )}
          {kind === "stock_adjustment" && (
            <Fld label="Reason">
              <select className="input" value={head.reason} onChange={(e) => set("reason", e.target.value)}>
                <option value="count">Physical count</option>
                <option value="opening">Opening stock</option>
                <option value="damage">Damage</option>
                <option value="expiry">Expiry write-off</option>
                <option value="other">Other</option>
              </select>
            </Fld>
          )}
          {!rep &&
            hf.map((fl) =>
              fl.type === "formula" ? (
                <Fld key={fl.id} label={fl.label}>
                  <div className="input flex items-center bg-muted/40 tabular-nums">{fmtValue(fl, headCalc.values[String(fl.id)])}</div>
                </Fld>
              ) : (
                <Fld key={fl.id} label={`${fl.label}${fl.required ? " *" : ""}`}>
                  <FieldInput
                    field={fl}
                    value={hcustom[String(fl.id)] ?? ""}
                    disabled={isSale && !fieldApplies(fl, ctype)}
                    invalid={tried && fl.required && fl.type !== "bool" && !String(hcustom[String(fl.id)] ?? "").trim()}
                    onChange={(v) => setHcustom((h) => ({ ...h, [String(fl.id)]: v }))}
                  />
                </Fld>
              ),
            )}
          <div className="sm:col-span-2 lg:col-span-4">
            <Fld label="Remarks">
              <input className="input" placeholder="Optional note" value={head.remarks ?? ""} onChange={(e) => set("remarks", e.target.value)} />
            </Fld>
          </div>
        </div>

        {showCredit && customer && (
          <div className={`flex flex-wrap gap-x-6 gap-y-1 rounded-b-xl border-t px-4 py-2.5 text-xs ${overLimit ? "border-red-100 bg-red-50/60" : "bg-muted/40"}`}>
            <span className="text-muted-foreground">
              Owes now: <b className="text-foreground">{fmtMoney(customer.balance)}</b>
            </span>
            <span className="text-muted-foreground">
              Credit limit: <b className="text-foreground">{customer.credit_limit === null ? "No limit" : fmtMoney(customer.credit_limit)}</b>
            </span>
            {customer.credit_limit !== null && (
              <span className="text-muted-foreground">
                Available: <b className={overLimit ? "text-red-700" : "text-emerald-700"}>{fmtMoney(customer.credit_limit - customer.balance)}</b>
              </span>
            )}
            <span className="text-muted-foreground">
              Credit days: <b className="text-foreground">{customer.credit_days}</b>
            </span>
            {cashOnlyOrder && <span className="text-muted-foreground">Cash-only shop: no credit. Payment is taken when it is delivered.</span>}
            {overLimit && kind !== "receipt" && <span className="font-medium text-red-700">This {meta.title.toLowerCase()} will go over the credit limit.</span>}
          </div>
        )}
        {(kind === "receipt" || kind === "supplier_payment") && (
          <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
            {ph.invoiceId || ph.billId
              ? `Applied to ${String(ph.sourceNo)} (open ${fmtMoney(Number(ph.amount))}). Any extra stays as advance.`
              : "Applied automatically to the oldest due bills first. Any extra stays as advance."}
          </p>
        )}
      </section>

      {/* ───── Lines ───── */}
      {cfg.lines && (
        <section className={SECTION}>
          <SectionHead
            title={`Items${usedLines.length ? ` (${usedLines.length})` : ""}`}
            action={
              <div className="flex shrink-0 gap-2">
                {!rep && layoutKind && setup && (
                  <ColumnsButton
                    kind={layoutKind}
                    fields={setup.fields}
                    layout={setup.layout}
                    customerTypes={[...new Set(lists.customers.map((c) => c.customer_type).filter((t): t is string => !!t))].sort()}
                  />
                )}
                {!cfg.fixed && (
                  <button type="button" className="btn shrink-0" onClick={() => setLines((ls) => [...ls, fresh()])}>
                    <PlusIcon className="size-4" /> Add item
                  </button>
                )}
              </div>
            }
          />
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  {colOrder.map((k) => (heads[k] ? <Fragment key={k}>{heads[k]}</Fragment> : null))}
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => {
                  const it = itemById.get(l.itemId);
                  const q = qtyOf(l);
                  const avail = l.itemId ? availableFor(l) : null;
                  const short =
                    avail !== null &&
                    (kind === "sales_order" || kind === "sales_invoice" || kind === "stock_transfer" || (kind === "stock_adjustment" && l.dir === "remove")) &&
                    outOf(l) > avail;
                  const lc = l.itemId && moneyKind ? calcOf(l) : null;
                  const p = isSale ? lc : null;
                  const pickedBatch = it?.has_batch && picksBatch ? options.allBatches.find((b) => String(b.id) === lineBatch(l)) : undefined;
                  const lockedItem = cfg.fixed || l.sourceId !== null;
                  const showStock = avail !== null && kind !== "purchase_order" && kind !== "grn";
                  const cells: Record<string, ReactNode> = {
                    "#": <td className="pt-3.5 text-xs tabular-nums text-muted-foreground">{idx + 1}</td>,
                    item: (
                      <td>
                        <select
                          className="input min-w-56"
                          value={l.itemId}
                          disabled={lockedItem}
                          onChange={(e) =>
                            withAdd(
                              "items",
                              (v) => setItem(l.key, itemById.get(v), l.rate),
                              (o) => setItem(l.key, o as ItemOpt, l.rate),
                              !isSale && head.supplierId && head.supplierId !== "other" ? { initial: { supplierId: head.supplierId }, title: QUICK.items.title } : undefined,
                            )(e.target.value)
                          }
                        >
                          <option value="">Select item…</option>
                          {!lockedItem && <option value={ADD}>{QUICK.items.option}</option>}
                          {lists.items.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.name}
                              {i.generic_name ? ` (${i.generic_name})` : i.code && i.code !== i.name ? ` (${i.code})` : ""}
                            </option>
                          ))}
                        </select>
                        {it && (
                          <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                            {it.pcs_per_carton > 1 && <Chip>{it.pcs_per_carton} pcs/ctn</Chip>}
                            {showStock && <Chip tone={avail! <= 0 || short ? "red" : "green"}>In stock: {fmtQty(avail!, it.pcs_per_carton)}</Chip>}
                            {restock && short && restockHref([l]) && (
                              <Link
                                href={restockHref([l])!}
                                className="inline-flex items-center gap-0.5 rounded-md border border-primary/30 bg-primary/5 px-1.5 py-0.5 font-medium text-primary hover:bg-primary/10"
                              >
                                <PlusIcon className="size-3" /> Add stock
                              </Link>
                            )}
                            {l.maxQty !== null && <Chip>Can return: {fmtQty(l.maxQty, it.pcs_per_carton)}</Chip>}
                            {it.has_batch && !picksBatch && <Chip>Batch tracked</Chip>}
                            {hasFree && <MarginChip buy={Number(l.rate) || 0} sell={it.sell_rate} paid={paidOf(l)} free={freeOf(l)} />}
                          </div>
                        )}
                      </td>
                    ),
                    supplier: showSupplierCol && (
                      <td>
                        <select
                          className={cn("input min-w-48", l.supplierId && l.supplierId !== head.supplierId && "border-amber-400 bg-amber-50 dark:bg-amber-500/10")}
                          aria-label="Supplier"
                          value={l.supplierId || head.supplierId}
                          onChange={(e) =>
                            withAdd(
                              "suppliers",
                              (v) => patch(l.key, { supplierId: v === head.supplierId ? "" : v }),
                              (o) => patch(l.key, { supplierId: String(o.id) }),
                            )(e.target.value)
                          }
                        >
                          <option value="">Select…</option>
                          <option value={ADD}>{QUICK.suppliers.option}</option>
                          {supplierOpts}
                          <option value={otherValue}>Other</option>
                        </select>
                      </td>
                    ),
                    dir: kind === "stock_adjustment" && (
                        <td>
                          <select className="input" value={l.dir} onChange={(e) => patch(l.key, { dir: e.target.value as Line["dir"] })}>
                            <option value="add">+ Add</option>
                            <option value="remove">− Remove</option>
                          </select>
                        </td>
                      ),
                    ctn: (
                      <td>
                        <input
                          className="input min-w-16 text-right tabular-nums"
                          inputMode="numeric"
                          placeholder={it && it.pcs_per_carton > 1 ? "0" : "–"}
                          disabled={!it || it.pcs_per_carton <= 1}
                          value={l.ctn}
                          onChange={(e) => patch(l.key, { ctn: e.target.value.replace(/\D/g, "") })}
                        />
                      </td>
                    ),
                    pcs: (
                      <td>
                        <input
                          className="input min-w-16 text-right tabular-nums"
                          inputMode="numeric"
                          placeholder="0"
                          value={l.pcs}
                          onChange={(e) => patch(l.key, { pcs: e.target.value.replace(/\D/g, "") })}
                        />
                      </td>
                    ),
                    free: hasFree && (
                        <td>
                          <div className="flex gap-1">
                            <input
                              className="input min-w-16 border-emerald-200 bg-emerald-50/40 text-right tabular-nums disabled:opacity-50"
                              inputMode="numeric"
                              placeholder={it && it.pcs_per_carton > 1 ? "ctn" : "–"}
                              aria-label="Free cartons"
                              title="Free cartons"
                              disabled={!it || it.pcs_per_carton <= 1}
                              value={l.freeCtn}
                              onChange={(e) => patch(l.key, { freeCtn: e.target.value.replace(/\D/g, "") })}
                            />
                            <input
                              className="input min-w-16 border-emerald-200 bg-emerald-50/40 text-right tabular-nums"
                              inputMode="numeric"
                              placeholder="pcs"
                              aria-label="Free pieces"
                              title="Free pieces"
                              value={l.free}
                              onChange={(e) => patch(l.key, { free: e.target.value.replace(/\D/g, "") })}
                            />
                          </div>
                          {freeOf(l) > 0 && (
                            <div className="mt-1 grid grid-cols-2 overflow-hidden rounded-md border text-[11px] font-medium" role="radiogroup" aria-label="Free pieces are">
                              {(
                                [
                                  ["extra", "Extra", "On top of the qty: you get more pieces, pay for the full qty."],
                                  ["included", "Included", "Part of the qty: same pieces, you pay for fewer."],
                                ] as const
                              ).map(([m, label, tip]) => (
                                <button
                                  key={m}
                                  type="button"
                                  role="radio"
                                  aria-checked={l.freeMode === m}
                                  title={tip}
                                  onClick={() => patch(l.key, { freeMode: m })}
                                  className={`px-1 py-1 transition-colors ${l.freeMode === m ? "bg-emerald-600 text-white" : "bg-background text-muted-foreground hover:bg-muted"}`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                      ),
                    disc: hasDisc
                      ? (
                        <td>
                          <input
                            className="input w-16 min-w-16 text-right tabular-nums"
                            inputMode="decimal"
                            aria-label="Discount %"
                            placeholder="0"
                            disabled={!it}
                            value={l.disc}
                            onChange={(e) => patch(l.key, { disc: e.target.value.replace(/[^\d.]/g, "") })}
                          />
                          {discOf(l) > 0 && Number(l.rate) > 0 && (
                            <div className="mt-1 text-right text-xs whitespace-nowrap text-muted-foreground">
                              {fmtMoney(Number(l.rate) * (1 - discOf(l) / 100))}/pc
                            </div>
                          )}
                        </td>
                        )
                      : isSale && p
                        ? (
                          <td>
                            <input
                            className="input w-16 min-w-16 text-right tabular-nums"
                            inputMode="decimal"
                            aria-label="Discount %"
                            placeholder="0"
                            disabled={!it}
                            value={l.disc}
                            onChange={(e) => patch(l.key, { disc: e.target.value.replace(/[^\d.]/g, "") })}
                          />
                          </td>
                          )
                        : null,
                    rejected: recv && (
                        <td>
                          <input
                            className="input min-w-16 text-right tabular-nums"
                            inputMode="numeric"
                            placeholder="0"
                            value={l.rejected}
                            onChange={(e) => patch(l.key, { rejected: e.target.value.replace(/\D/g, "") })}
                          />
                        </td>
                      ),
                    batch: isSale
                      ? (
                          <td>
                            {it?.has_batch && picksBatch ? (
                              <BatchPicker
                                batches={batchesOf(l.itemId)}
                                empty={options.allBatches.filter(
                                  (b) => String(b.item_id) === l.itemId && !batchesOf(l.itemId).some((x) => x.id === b.id),
                                )}
                                value={lineBatch(l)}
                                ppc={it.pcs_per_carton}
                                isExpired={isExpired}
                                onChange={(batchId) => patch(l.key, { batchId })}
                                onSplit={!cfg.fixed ? () => splitLine(l) : undefined}
                              />
                            ) : (
                              <span className="text-xs text-muted-foreground">{it?.has_batch ? "Soonest expiry" : "—"}</span>
                            )}
                          </td>
                        )
                      : recv || kind === "stock_adjustment"
                        ? (
                        <td>
                          {it?.has_batch && (recv || l.dir === "add") ? (
                            <div>
                              <div className="flex gap-1">
                                <input
                                  className={`input w-28 ${tried && batchMissing(l).no ? "border-red-400 bg-red-50" : ""}`}
                                  placeholder="Batch no. *"
                                  aria-label="Batch number (required)"
                                  aria-invalid={tried && batchMissing(l).no}
                                  value={l.batchNo}
                                  onChange={(e) => patch(l.key, { batchNo: e.target.value })}
                                />
                                <ExpiryInput
                                  className="w-28"
                                  aria-label="Expiry (required)"
                                  invalid={tried && batchMissing(l).exp}
                                  value={l.expiry}
                                  onChange={(expiry) => patch(l.key, { expiry })}
                                />
                              </div>
                              <div className={`mt-1 text-xs ${tried && (batchMissing(l).no || batchMissing(l).exp) ? "font-medium text-red-600" : "text-muted-foreground"}`}>
                                {tried && (batchMissing(l).no || batchMissing(l).exp) ? "Batch no. and expiry are required" : null}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">{it?.has_batch ? "auto (first expiry)" : "—"}</span>
                          )}
                        </td>
                          )
                        : poBatchCol
                          ? (
                        <td className="pt-3 text-xs text-muted-foreground">
                          {it?.has_batch ? (
                            "On GRN"
                          ) : (
                            "—"
                          )}
                        </td>
                            )
                          : null,
                    expiry: isSale ? (
                          <td className="whitespace-nowrap pt-3.5 text-sm tabular-nums">
                            {fmtExpiry(pickedBatch?.expiry_date) || <span className="text-muted-foreground/50">—</span>}
                          </td>
                    ) : null,
                    bonus: isSale ? (
                          <td>
                            <input
                              className="input min-w-16 border-emerald-200 bg-emerald-50/40 text-right tabular-nums"
                              inputMode="numeric"
                              placeholder="0"
                              aria-label="Bonus pieces"
                              disabled={!it}
                              value={l.bonus}
                              onChange={(e) => patch(l.key, { bonus: e.target.value.replace(/\D/g, "") })}
                            />
                            <div className="mt-1 text-right text-xs text-muted-foreground">pcs</div>
                          </td>
                    ) : null,
                    rate: (showRate || kind === "stock_adjustment") && (
                      swapPrice && !(Number(l.bonus) > 0) ? (
                        <td className="num whitespace-nowrap pt-3.5 tabular-nums text-muted-foreground">{it ? fmtMoney(0) : "—"}</td>
                      ) : (
                        <td>
                          <input
                            className="input min-w-24 text-right tabular-nums"
                            inputMode="decimal"
                            disabled={kind === "stock_adjustment" && l.dir === "remove"}
                            placeholder={kind === "stock_adjustment" ? "auto" : "0"}
                            value={l.rate}
                            onChange={(e) => patch(l.key, { rate: e.target.value })}
                          />
                          {it && it.pcs_per_carton > 1 && Number(l.rate) > 0 && (
                            <div className="mt-1 text-right text-xs text-muted-foreground">{fmtMoney(Number(l.rate) * it.pcs_per_carton)}/ctn</div>
                          )}
                        </td>
                      )
                      ),
                    net_rate:
                      isSale && p ? (
                        swapPrice && !(Number(l.bonus) > 0) ? (
                          <td>
                            <NetRateInput rate={l.rate} disc={discOf(l)} disabled={!it} onRate={(rate) => patch(l.key, { rate })} />
                          </td>
                        ) : (
                          <td className="num whitespace-nowrap pt-3.5 tabular-nums">{it ? fmtMoney(Number(l.bonus) > 0 ? 0 : p.netRate) : <span className="text-muted-foreground/50">—</span>}</td>
                        )
                      ) : null,
                    tax: isSale && p ? (
                          <td>
                            <input
                            className="input w-16 min-w-16 text-right tabular-nums"
                            inputMode="decimal"
                            aria-label="Sale tax %"
                            placeholder="0"
                            disabled={!it}
                            value={l.tax}
                            onChange={(e) => patch(l.key, { tax: e.target.value.replace(/[^\d.]/g, "") })}
                          />
                            {p.tax > 0 && <div className="mt-1 text-right text-xs text-muted-foreground">{fmtMoney(p.tax)}</div>}
                          </td>
                    ) : null,
                    awh: isSale && p ? (
                          <td>
                            <input
                            className="input w-16 min-w-16 text-right tabular-nums"
                            inputMode="decimal"
                            aria-label="AWH tax %"
                            placeholder="0"
                            disabled={!it}
                            value={l.awh}
                            onChange={(e) => patch(l.key, { awh: e.target.value.replace(/[^\d.]/g, "") })}
                          />
                            {p.awh > 0 && <div className="mt-1 text-right text-xs text-muted-foreground">{fmtMoney(p.awh)}</div>}
                          </td>
                    ) : null,
                    condition: kind === "sales_return" && (
                        <td>
                          <select className="input" value={l.condition} onChange={(e) => patch(l.key, { condition: e.target.value as Line["condition"] })}>
                            <option value="good">Good (back to stock)</option>
                            <option value="damaged">Damaged (credit only)</option>
                          </select>
                        </td>
                      ),
                    qty: (
                      <td className={`num whitespace-nowrap pt-3.5 ${short ? "font-semibold text-red-600" : "text-foreground"}`}>
                        {isSale ? (
                          outOf(l) ? (
                            it ? fmtQty(outOf(l), it.pcs_per_carton) : outOf(l)
                          ) : (
                            <span className="text-muted-foreground/50">—</span>
                          )
                        ) : q ? (
                          it ? fmtQty(q, it.pcs_per_carton) : q
                        ) : (
                          <span className="text-muted-foreground/50">—</span>
                        )}
                        {isSale && Number(l.bonus) > 0 && q > 0 && (
                          <div className="text-xs font-normal text-muted-foreground">
                            {qtyText(l, q)} + {Number(l.bonus)} bonus
                          </div>
                        )}
                        {freeOf(l) > 0 &&
                          (freeTooMany(l) ? (
                            <div className="text-xs font-semibold text-red-600">free is more than qty</div>
                          ) : l.freeMode === "included" ? (
                            <div className="mt-0.5 text-xs leading-snug">
                              <div className="font-medium text-emerald-700">incl. {qtyText(l, freeOf(l))} free 🎁</div>
                              <div className="text-muted-foreground">pay for {qtyText(l, paidOf(l))}</div>
                              <div className="border-t font-semibold text-foreground">{qtyText(l, stockOf(l))} in stock</div>
                            </div>
                          ) : (
                            <div className="mt-0.5 text-xs leading-snug">
                              <div className="text-muted-foreground">{qtyText(l, q)} paid</div>
                              <div className="font-medium text-emerald-700">+ {qtyText(l, freeOf(l))} free 🎁</div>
                              <div className="border-t font-semibold text-foreground">= {qtyText(l, stockOf(l))} in stock</div>
                            </div>
                          ))}
                        {short && <div className="text-xs font-normal">{kind === "sales_order" ? "invoice waits for stock" : "not enough stock"}</div>}
                      </td>
                    ),
                    amount: showRate ? (
                        <td className="num whitespace-nowrap pt-3.5 font-medium">
                          {amountOf(l) ? fmtMoney(amountOf(l)) : <span className="text-muted-foreground/50">—</span>}
                          {freeOf(l) > 0 && !freeTooMany(l) && <div className="text-xs font-normal text-muted-foreground">for {qtyText(l, paidOf(l))} paid only</div>}
                          {lc?.customs.filter((c) => c.amount && c.role !== "commission").map((c) => (
                            <div key={c.id} className="text-xs font-normal whitespace-nowrap text-muted-foreground">
                              {c.role === "discount" ? "−" : "+"} {c.label} {fmtMoney(c.amount)}
                            </div>
                          ))}
                        </td>
                    ) : null,
                    remove: !cfg.fixed && (
                        <td className="pt-3">
                          <button
                            type="button"
                            className="rounded-md p-1.5 text-muted-foreground/60 transition-colors hover:bg-red-50 hover:text-red-600 group-hover:text-muted-foreground"
                            title="Remove line"
                            aria-label="Remove line"
                            onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                          >
                            <XIcon className="size-4" />
                          </button>
                        </td>
                      ),
                  };
                  for (const fl of shownLineFields) cells[fieldColKey(fl.id)] = <td key={fl.id}>{customCell(l, fl, lc)}</td>;
                  return (
                    <tr key={l.key} className="group">
                      {colOrder.map((k) => (cells[k] ? <Fragment key={k}>{cells[k]}</Fragment> : null))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!cfg.fixed && (
            <button
              type="button"
              className="flex w-full items-center gap-1.5 rounded-b-xl border-t border-dashed px-4 py-2.5 text-left text-sm font-medium text-primary transition-colors hover:bg-accent"
              onClick={() => setLines((ls) => [...ls, fresh()])}
            >
              <PlusIcon className="size-4" /> Add another item
            </button>
          )}
        </section>
      )}

      {/* ───── Payment (sales invoice): always Pending until delivered ───── */}
      {kind === "sales_invoice" && !rep && (
        <p className="rounded-xl border bg-muted/50 px-4 py-2.5 text-sm text-muted-foreground">
          Payment status will be <b>Pending</b>. Once the delivery man delivers it he records what the shop pays (nothing, part, or all).
        </p>
      )}
      {/* ───── Location (salesperson) ───── */}
      {rep && (
        <section className={SECTION}>
          <SectionHead title="Location" />
          <OrderLocation value={loc} onChange={setLoc} missing={tried && !locReady(loc)} />
        </section>
      )}
      {/* ───── Proof / attachments ───── */}
      {!rep && (
      <section className={SECTION}>
        <SectionHead
          title={`${kind === "receipt" || kind === "supplier_payment" ? "Payment proof" : "Attachments"}${files.length ? ` (${files.length})` : ""}`}
        />
        <div className="p-4">
          <PendingAttachments files={files} onChange={setFiles} />
        </div>
      </section>
      )}

      {error && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ───── Sticky action bar ───── */}
      <div className="no-print sticky bottom-0 z-10 -mx-4 border-t bg-background/95 px-4 py-3 shadow-[0_-4px_12px_-6px_rgb(0_0_0/0.08)] backdrop-blur supports-[backdrop-filter]:bg-background/80 md:-mx-8 md:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm text-muted-foreground">
            {cfg.lines && (
              <span>
                {usedLines.length} item{usedLines.length === 1 ? "" : "s"} · {totalPcs} {totalFree > 0 ? "paid" : "pcs"}
                {totalFree > 0 && (
                  <>
                    <span className="ml-1 font-medium text-emerald-700">+ {totalFree} free 🎁</span>
                    <span className="ml-1 font-semibold text-foreground">= {totalPcs + totalFree} pcs</span>
                  </>
                )}
              </span>
            )}
            {showRate && headCalc.customs.some((c) => c.amount) && (
              <span className="tabular-nums">
                Subtotal {fmtMoney(subtotal)}
                {headCalc.customs
                  .filter((c) => c.amount)
                  .map((c) => (
                    <span key={c.id} className="ml-2">
                      {c.role === "discount" ? "−" : "+"} {c.label} {fmtMoney(c.amount)}
                    </span>
                  ))}
              </span>
            )}
            {showRate && (
              <span>
                Total <span className="ml-1 text-lg font-semibold text-foreground tabular-nums">{fmtMoney(total)}</span>
              </span>
            )}
            {noStock && <span className="font-medium text-red-700">Not enough stock: reduce the quantity marked in red to continue.</span>}
            {restockAll && (
              <Link href={restockAll} className="btn h-8 px-2.5 text-sm">
                <PlusIcon className="size-4" /> Order missing stock
              </Link>
            )}
            {shortOrder && (
              <span className="font-medium text-amber-700">Low stock: the order will be saved, and invoiced once stock is added.</span>
            )}
            {kind === "sales_invoice" && paidNow > 0 && (
              <span>
                Paid now <b className="text-emerald-700 tabular-nums">{fmtMoney(paidNow)}</b> · On credit{" "}
                <b className="text-foreground tabular-nums">{fmtMoney(onCredit)}</b>
              </span>
            )}
            {(kind === "receipt" || kind === "supplier_payment") && Number(head.amount) > 0 && (
              <span>
                Amount <span className="ml-1 text-lg font-semibold text-foreground tabular-nums">{fmtMoney(Number(head.amount))}</span>
              </span>
            )}
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none">
            <Link href={listHref} className="btn">
              Cancel
            </Link>
            {!rep && !receive && (
              <button type="button" className="btn" disabled={pending} onClick={() => save(false)}>
                Save as draft
              </button>
            )}
            <button type="button" className="btn-primary px-4" disabled={pending || noStock} title={noStock ? "Not enough stock for one or more items" : undefined} onClick={() => save(true)}>
              {pending && <Loader2Icon className="size-4 animate-spin" />}
              {pending ? "Saving…" : rep ? "Place order" : receiptCount > 1 ? `Save & Confirm (${receiptCount})` : "Save & Confirm"}
            </button>
          </div>
        </div>
      </div>

      <Modal
        open={!!quick}
        title={quick ? (quick.title ?? (rep && quick.kind === "customers" ? "New shop" : QUICK[quick.kind].title)) : ""}
                onClose={closeQuick}
      >
        {quick && (
          <MasterForm
            key={quick.kind}
            kind={quick.kind}
            initial={quick.initial ?? null}
            editId={null}
            territories={lists.territories}
            salespersons={lists.salespersons}
            suppliers={lists.suppliers}
            customerTypes={options.customerTypes}
            onSaved={onQuickSaved}
            onCancel={closeQuick}
            rep={rep}
          />
        )}
      </Modal>
    </div>
  );
}

/**
 * Buying side: what the distributor earns per piece when selling at the item's selling rate.
 * Free scheme pieces lower the real cost: (paid qty × rate) ÷ (paid + free).
 */
function MarginChip({ buy, sell, paid, free }: { buy: number; sell: number; paid: number; free: number }) {
  if (!buy || !sell) return null;
  const cost = free > 0 && paid > 0 ? (paid * buy) / (paid + free) : buy;
  const pct = ((sell - cost) / cost) * 100;
  const tone = pct < 0 ? "red" : pct < 3 ? "amber" : "green";
  return (
    <Chip tone={tone}>
      Sell {fmtMoney(sell)} · earn {pct.toFixed(1)}%{free > 0 && paid > 0 ? ` (with free: cost ${fmtMoney(cost)}/pc)` : ""}
    </Chip>
  );
}

function Fld({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
    </div>
  );
}

/** Card frame shared by the form's sections. */
const SECTION = "rounded-xl border bg-card text-card-foreground shadow-xs";

const isOtherSupplier = (name: string) => name.trim().toLowerCase() === "other";

/**
 * The sales price typed as Net Rate (price after discount). Stored as the line's T.P, so with a discount the T.P is
 * worked back from it. Keeps its own text while focused so typing "10." or "0.5" isn't rewritten mid-way.
 */
function NetRateInput({ rate, disc, disabled, onRate }: { rate: string; disc: number; disabled?: boolean; onRate: (rate: string) => void }) {
  const factor = 1 - disc / 100;
  const shown = rate === "" ? "" : disc ? String(Math.round(Number(rate) * factor * 100) / 100) : rate;
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      className="input min-w-24 text-right tabular-nums"
      inputMode="decimal"
      placeholder="0"
      aria-label="Net rate"
      disabled={disabled}
      value={draft ?? shown}
      onFocus={() => setDraft(shown)}
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        onRate(v === "" || !disc || factor <= 0 ? v : String(Math.round((Number(v) / factor) * 10000) / 10000));
      }}
    />
  );
}

function SectionHead({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

const CHIP = {
  gray: "bg-muted text-muted-foreground",
  green: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-700",
  red: "bg-red-50 text-red-700",
} as const;

type BatchOpt = FormOptions["batches"][number];

/** Sales line: which batch to sell from. Starts on the soonest-expiring batch in stock; each batch listed once. */
function BatchPicker({
  batches,
  empty,
  value,
  ppc,
  isExpired,
  onChange,
  onSplit,
}: {
  batches: BatchOpt[];
  /** Batches of this item with no stock in this warehouse: shown, not pickable. */
  empty: FormOptions["allBatches"];
  value: string;
  ppc: number;
  isExpired: (b: BatchOpt) => boolean;
  onChange: (batchId: string) => void;
  onSplit?: () => void;
}) {
  const missing = value && !batches.some((b) => String(b.id) === value) && !empty.some((b) => String(b.id) === value);
  return (
    <div className="flex flex-col items-start gap-1 text-xs">
      <select
        className="input min-w-44"
        aria-label="Batch"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {!value && <option value="">No batch in stock here</option>}
        {missing && <option value={value}>Picked batch: not in stock in this warehouse</option>}
        {batches.map((b) => (
          <option key={b.id} value={b.id} disabled={isExpired(b)}>
            {b.batch_no} · {fmtQty(b.qty, ppc)}
            {isExpired(b) ? " · EXPIRED" : ""}
          </option>
        ))}
        {empty.map((b) => (
          <option key={`e${b.id}`} value={b.id} disabled>
            {b.batch_no} · no stock here
          </option>
        ))}
      </select>
      {onSplit && batches.length > 1 && (
        <button
          type="button"
          className="font-medium text-primary hover:underline"
          onClick={onSplit}
        >
          + Split into another batch
        </button>
      )}
    </div>
  );
}

function Chip({ children, tone = "gray" }: { children: ReactNode; tone?: keyof typeof CHIP }) {
  return <span className={`rounded-md px-1.5 py-0.5 font-medium ${CHIP[tone]}`}>{children}</span>;
}

/** Input for one custom column value, by its type. */
function FieldInput({ field, value, disabled, invalid, onChange }: { field: DocField; value: string | boolean; disabled?: boolean; invalid?: boolean; onChange: (v: string | boolean) => void }) {
  const cls = `input min-w-24 ${invalid ? "border-red-400 bg-red-50" : ""}`;
  switch (field.type) {
    case "bool":
      return (
        <label className="flex h-9 items-center">
          <Checkbox aria-label={field.label} disabled={disabled} checked={value === true} onCheckedChange={(c) => onChange(c === true)} />
        </label>
      );
    case "select":
      return (
        <select className={cls} aria-label={field.label} disabled={disabled} value={String(value)} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {(field.config.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    case "date":
      return <input type="date" className={cls} aria-label={field.label} disabled={disabled} value={String(value)} onChange={(e) => onChange(e.target.value)} />;
    case "text":
      return <input className={cls} aria-label={field.label} disabled={disabled} maxLength={200} value={String(value)} onChange={(e) => onChange(e.target.value)} />;
    default:
      return (
        <input
          className={`${cls} w-24 text-right tabular-nums`}
          inputMode={field.type === "int" ? "numeric" : "decimal"}
          aria-label={field.label}
          placeholder="0"
          disabled={disabled}
          value={String(value)}
          onChange={(e) => onChange(e.target.value.replace(field.type === "int" ? /[^\d]/g : /[^\d.\-]/g, ""))}
        />
      );
  }
}
