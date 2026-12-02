"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlertIcon, Loader2Icon, PlusIcon, XIcon } from "lucide-react";
import { useCallback, useMemo, useState, useTransition, type ReactNode } from "react";
import { createDocAction } from "@/app/actions";
import { toast } from "@/lib/toast";
import { createRepOrderAction } from "@/app/rep-actions";
import { DOC_META, docHref, fmtMoney, fmtQty, rateLabel, type DocKind } from "@/lib/docs-meta";
import type { FormOptions, Prefill } from "@/server/queries";
import { PendingAttachments, uploadFiles } from "./Attachments";
import { MasterForm } from "./MasterForm";
import { Modal } from "./Modal";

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
  sourceId: number | null;
  maxQty: number | null;
  condition: "good" | "damaged";
  dir: "add" | "remove";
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

type WhKind = "godown" | "van";
type QuickKind = "customers" | "suppliers" | "salespersons" | "warehouses" | "items";
const QUICK: Record<QuickKind, { title: string; option: string; subtitle: string }> = {
  customers: { title: "New customer (shop)", option: "+ Add new customer…", subtitle: "Saved to Setup → Customers and selected here." },
  suppliers: { title: "New supplier", option: "+ Add new supplier…", subtitle: "Saved to Setup → Suppliers and selected here." },
  salespersons: { title: "New salesperson", option: "+ Add new salesperson…", subtitle: "Saved to Setup → Salespeople and selected here." },
  warehouses: { title: "New warehouse / van", option: "+ Add new warehouse / van…", subtitle: "Saved to Setup → Warehouses & Vans and selected here." },
  items: { title: "New item", option: "+ Add new item…", subtitle: "Saved to Setup → Items and selected on this line." },
};

type Lists = Omit<FormOptions, "stock" | "batches" | "customerTypes">;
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
        pcs_per_carton: num(r.pcsPerCarton) || 1,
        has_batch: Boolean(r.hasBatch),
        buy_rate: num(r.buyRate),
        sell_rate: num(r.sellRate),
      } satisfies ItemOpt;
    case "customers":
      return {
        id,
        name,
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
  sourceId: null,
  maxQty: null,
  condition: "good",
  dir: "add",
});

export function DocForm({
  kind,
  options,
  prefill,
  defaults,
  rep = false,
}: {
  /** Salesperson mode: own shops only, fixed prices, no warehouse / salesperson / attachments, books straight away. */
  rep?: boolean;
  kind: DocKind;
  options: FormOptions;
  prefill: Prefill | null;
  /** Starting values from the URL, e.g. ?customer=5 from the customer ledger. */
  defaults?: { customerId?: string; supplierId?: string };
}) {
  const router = useRouter();
  const cfg = CFG[kind];
  const meta = DOC_META[kind];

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
      toWarehouseId: String(lists.warehouses.find((w) => w.kind === "van")?.id ?? ""),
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

  const [lines, setLines] = useState<Line[]>(() => {
    if (prefill?.lines.length) {
      return (prefill.lines as Record<string, unknown>[]).map((l) => {
        const itemId = String(l.item_id);
        const p = itemById.get(itemId)?.pcs_per_carton ?? 1;
        const q = Number(l.qty ?? 0);
        return {
          ...blankLine(),
          itemId,
          ctn: p > 1 ? String(Math.floor(q / p) || "") : "",
          pcs: p > 1 ? String(q % p || "") : String(q || ""),
          rate: String(Number(l.rate ?? 0)),
          sourceId: Number(l.po_line_id ?? l.grn_line_id ?? l.so_line_id ?? l.invoice_line_id),
          maxQty: l.max_qty !== undefined ? Number(l.max_qty) : null,
          ...(() => {
            const f = Number(l.free_qty ?? 0);
            return { freeCtn: p > 1 ? String(Math.floor(f / p) || "") : "", free: p > 1 ? String(f % p || "") : String(f || "") };
          })(),
        };
      });
    }
    return cfg.lines ? [blankLine()] : [];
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
  const stockOf = (l: Line) => paidOf(l) + freeOf(l);
  const amountOf = (l: Line) => paidOf(l) * (Number(l.rate) || 0);
  const total = lines.reduce((s, l) => s + amountOf(l), 0);
  // Sales invoice: always "Pending" when made, even for a cash-only shop. The delivery man collects on delivery and the
  // office books the receipt then, so nothing is paid here.
  const paidNow = 0;
  const onCredit = Math.max(0, total - paidNow);

  const stockWh = kind === "stock_transfer" ? head.fromWarehouseId : head.warehouseId;
  const available = (itemId: string) =>
    options.stock.find((s) => String(s.item_id) === itemId && String(s.warehouse_id) === stockWh)?.qty ?? 0;

  /** Goods leave (or are promised) here, so the quantity must be in stock. */
  const checksStock = !rep && (kind === "sales_order" || kind === "sales_invoice" || kind === "stock_transfer");
  const lacksStock = (l: Line) => checksStock && !!l.itemId && qtyOf(l) > available(l.itemId);
  const setItem = (key: number, it: ItemOpt | undefined, prevRate: string) => {
    const rate = cfg.rate === "sell" ? it?.sell_rate : cfg.rate === "buy" ? it?.buy_rate : 0;
    patch(key, { itemId: it ? String(it.id) : "", rate: rate ? String(rate) : prevRate });
  };

  const pickCustomer = (c: CustomerOpt | undefined, id: string) =>
    setHead((h) => ({
      ...h,
      customerId: id,
      salespersonId: c?.salesperson_id ? String(c.salesperson_id) : h.salespersonId,
      // Cash-only shop: start with "Paid in full now". Any other shop: nothing paid yet (the delivery man records payment).
      payMode: "credit",
    }));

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
          lines: used.map((l) => ({ soLineId: l.sourceId, itemId: l.itemId, qty: qtyOf(l), rate: l.rate || 0 })),
        };
      case "purchase_order":
        return {
          ...base,
          supplierId: head.supplierId,
          warehouseId: head.warehouseId,
          lines: used.map((l) => ({ itemId: l.itemId, qty: paidOf(l), freeQty: freeOf(l), rate: l.rate || 0 })),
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
            batchNo: l.batchNo || null,
            expiryDate: l.expiry || null,
          })),
        };
      case "purchase_bill":
        return {
          ...base,
          supplierId: head.supplierId,
          grnId: ph.grnId,
          supplierBillNo: head.supplierBillNo || null,
          dueDate: head.dueDate || null,
          lines: used.map((l) => ({ grnLineId: l.sourceId, qty: qtyOf(l), rate: l.rate || 0 })),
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
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [pending, start] = useTransition();
  /** GRN: batch-tracked items must have a batch no. and expiry before saving. */
  const batchMissing = (l: Line) => {
    if (kind !== "grn" || !itemById.get(l.itemId)?.has_batch || stockOf(l) <= 0) return { no: false, exp: false };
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
      const bad = lines.find((l) => l.itemId && freeTooMany(l));
      if (bad) return fail(`${itemById.get(bad.itemId)?.name ?? "An item"}: free (${qtyText(bad, freeOf(bad))}) can't be more than the total qty (${qtyText(bad, qtyOf(bad))}) when they are included.`);
      if (rep) {
        const r = await createRepOrderAction(payload());
        if (!r.ok) return fail(r.error);
        toast.success("Order placed");
        return router.push(`/rep/orders/${r.id}?placed=1`);
      }
      const res = await createDocAction(kind, payload(), submit);
      if (!res.ok && !res.id) return fail(res.error);
      // The document exists now (submitted, or saved as draft): attach the proof files to it.
      const failed = res.id && files.length ? await uploadFiles(kind, res.id, files) : [];
      const msgs = [...(!res.ok ? [res.error] : res.warning ? [res.warning] : []), ...(failed.length ? [`Saved, but some files did not upload: ${failed.join("; ")}`] : [])];
      // With ?err= the document page shows it as a warning toast (Flash); otherwise confirm here.
      if (!msgs.length) toast.success(submit ? `${meta.title} saved & confirmed` : `${meta.title} saved as draft`);
      router.push(msgs.length ? `${docHref(kind, res.id!)}?err=${encodeURIComponent(msgs.join(" "))}` : docHref(kind, res.id!));
    });

  // ───── render helpers ─────
  const fromSource = !!prefill;
  const showRate = cfg.lines === "items" || cfg.lines === "grn" || cfg.lines === "bill";
  // PO: batch no. / expiry are only known when the goods arrive, so just say where they go.
  const poBatchCol = kind === "purchase_order" && lines.some((l) => itemById.get(l.itemId)?.has_batch);

  // Warehouses (godowns) and vans are never mixed in one dropdown. Documents that can use either
  // get a Warehouse / Van switch; buying and sales orders only ever use warehouses.
  const WH_ONLY = kind === "purchase_order" || kind === "grn" || kind === "sales_order";
  const kindOf = (id: string) => lists.warehouses.find((w) => String(w.id) === id)?.kind as WhKind | undefined;
  const [whType, setWhType] = useState<Record<string, WhKind>>(() => ({
    warehouseId: WH_ONLY ? "godown" : (kindOf(head.warehouseId) ?? "godown"),
    fromWarehouseId: kindOf(head.fromWarehouseId) ?? "godown",
    toWarehouseId: kindOf(head.toWarehouseId) ?? "van",
  }));

  const switchType = (k: string, t: WhKind) => {
    setWhType((w) => ({ ...w, [k]: t }));
    if (kindOf(head[k]) !== t) set(k, String(lists.warehouses.find((w) => w.kind === t)?.id ?? ""));
  };

  const whSelect = (k: string, label: string) => {
    const t: WhKind = WH_ONLY ? "godown" : whType[k];
    const word = t === "van" ? "van" : "warehouse";
    const opts = lists.warehouses.filter((w) => w.kind === t);
    return (
      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <label className="label mb-0">{WH_ONLY ? (label ? `${label} warehouse *` : "Warehouse *") : `${label} *`}</label>
          {!WH_ONLY && (
            <div className="inline-flex rounded-md bg-muted p-0.5 text-[11px] font-medium" role="group" aria-label={`${label}: warehouse or van`}>
              {(["godown", "van"] as const).map((x) => (
                <button
                  key={x}
                  type="button"
                  aria-pressed={t === x}
                  onClick={() => switchType(k, x)}
                  className={`rounded px-2 py-0.5 transition-colors ${t === x ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                >
                  {x === "van" ? "Van" : "Warehouse"}
                </button>
              ))}
            </div>
          )}
        </div>
        <select
          className="input"
          value={kindOf(head[k]) === t ? head[k] : ""}
          onChange={(e) =>
            withAdd(
              "warehouses",
              (v) => set(k, v),
              (o) => {
                setWhType((w) => ({ ...w, [k]: (o.kind as WhKind) ?? t }));
                set(k, String(o.id));
              },
              { initial: { kind: t }, title: t === "van" ? "New van" : "New warehouse" },
            )(e.target.value)
          }
        >
          <option value="">{opts.length ? `Select ${word}…` : `No ${word}s yet`}</option>
          <option value={ADD}>+ Add new {word}…</option>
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
  const cashOnlyOrder = kind === "sales_order" && customer?.credit_limit === 0;
  const overLimit = customer && customer.credit_limit !== null && exposureAfter > customer.credit_limit && !cashOnlyOrder;

  const usedLines = lines.filter((l) => l.itemId && qtyOf(l) + freeOf(l) > 0);
  const totalPcs = usedLines.reduce((s, l) => s + paidOf(l), 0);
  const totalFree = usedLines.reduce((s, l) => s + freeOf(l), 0);
  const listHref = rep ? "/rep/orders" : docHref(kind);

  return (
    <div className="space-y-4 pb-24">
      {/* ───── Details ───── */}
      <section className={SECTION}>
        <SectionHead title="Details" hint={fromSource ? `Filled from ${String(ph.sourceNo)}` : "Fields marked * are required"} />
        <div className="grid gap-x-4 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          {meta.party === "customer" && (
            <Fld label="Customer (shop) *">
              <select
                className="input"
                value={head.customerId}
                disabled={fromSource}
                onChange={(e) =>
                  withAdd(
                    "customers",
                    (v) => pickCustomer(lists.customers.find((c) => String(c.id) === v), v),
                    (o) => pickCustomer(o as CustomerOpt, String(o.id)),
                  )(e.target.value)
                }
              >
                <option value="">Select…</option>
                {!rep && <option value={ADD}>{QUICK.customers.option}</option>}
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
                disabled={fromSource}
                onChange={(e) => withAdd("suppliers", (v) => set("supplierId", v), (o) => set("supplierId", String(o.id)))(e.target.value)}
              >
                <option value="">Select…</option>
                <option value={ADD}>{QUICK.suppliers.option}</option>
                {lists.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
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
            !rep &&
            kind !== "purchase_bill" &&
            whSelect(
              "warehouseId",
              kind === "sales_return" ? "Return into" : kind === "grn" || kind === "purchase_order" ? "Receive into" : kind === "sales_invoice" ? "Deliver from" : kind === "stock_adjustment" ? "Stock at" : "",
            )
          )}
          {!rep && (
            <Fld label="Date">
              <input type="date" className="input" value={head.date} onChange={(e) => set("date", e.target.value)} />
            </Fld>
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
          {kind === "grn" && (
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
            hint="Enter cartons + loose pieces. Qty and amount are worked out for you."
            action={
              !cfg.fixed && (
                <button type="button" className="btn shrink-0" onClick={() => setLines((ls) => [...ls, blankLine()])}>
                  <PlusIcon className="size-4" /> Add item
                </button>
              )
            }
          />
          {rep ? (
            <ul className="divide-y">
              {lines.map((l, idx) => {
                const it = itemById.get(l.itemId);
                const q = qtyOf(l);
                return (
                  <li key={l.key} className="space-y-3 px-4 py-3">
                    <div className="flex items-start gap-2">
                      <span className="mt-2.5 w-4 shrink-0 text-xs tabular-nums text-muted-foreground">{idx + 1}</span>
                      <select
                        className="input py-2.5 text-base sm:text-sm"
                        aria-label="Item"
                        value={l.itemId}
                        onChange={(e) => setItem(l.key, itemById.get(e.target.value), l.rate)}
                      >
                        <option value="">Select item…</option>
                        {lists.items.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name} ({i.code})
                          </option>
                        ))}
                      </select>
                      {lines.length > 1 && (
                        <button
                          type="button"
                          className="rounded-md p-2.5 text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600"
                          aria-label="Remove item"
                          onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                        >
                          <XIcon className="size-4" />
                        </button>
                      )}
                    </div>
                    {it && (
                      <div className="grid grid-cols-2 items-end gap-3 pl-6">
                        {it.pcs_per_carton > 1 ? (
                          <label>
                            <span className="label">Cartons</span>
                            <input
                              className="input py-2.5 text-right text-base tabular-nums sm:text-sm"
                              inputMode="numeric"
                              placeholder="0"
                              value={l.ctn}
                              onChange={(e) => patch(l.key, { ctn: e.target.value.replace(/\D/g, "") })}
                            />
                          </label>
                        ) : (
                          <span />
                        )}
                        <label>
                          <span className="label">{it.pcs_per_carton > 1 ? "Loose pieces" : "Pieces"}</span>
                          <input
                            className="input py-2.5 text-right text-base tabular-nums sm:text-sm"
                            inputMode="numeric"
                            placeholder="0"
                            value={l.pcs}
                            onChange={(e) => patch(l.key, { pcs: e.target.value.replace(/\D/g, "") })}
                          />
                        </label>
                        <div className="col-span-2 flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2 text-sm">
                          <span className="text-muted-foreground">
                            {q ? <b className="text-foreground">{fmtQty(q, it.pcs_per_carton)}</b> : "No quantity yet"}
                            {Number(l.rate) > 0 && <span className="ml-1 text-xs">× {fmtMoney(Number(l.rate))}/pc</span>}
                          </span>
                          <b className="tabular-nums text-foreground">{amountOf(l) ? fmtMoney(amountOf(l)) : "—"}</b>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="w-8">#</th>
                  <th className="min-w-56">Item</th>
                  {kind === "stock_adjustment" && <th className="w-32">Add / Remove</th>}
                  <th className="w-20 min-w-20">Ctn</th>
                  <th className="w-20 min-w-20">Pcs</th>
                  {hasFree && (
                    <th className="w-44 min-w-40 whitespace-nowrap" title="Goods the supplier gives free under a scheme, in cartons and/or pieces. Choose whether they come on top of the qty (Extra) or are part of it (Included). Never charged, added to stock at zero cost.">
                      Free 🎁 <span className="font-normal text-muted-foreground">ctn + pcs</span>
                    </th>
                  )}
                  {kind === "grn" && <th className="w-24 whitespace-nowrap">Rejected pcs</th>}
                  {(showRate || kind === "stock_adjustment") && <th className="w-28 whitespace-nowrap">{rateLabel(kind)}</th>}
                  {(kind === "grn" || kind === "stock_adjustment" || poBatchCol) && <th>Batch / Expiry</th>}
                  {kind === "sales_return" && <th>Condition</th>}
                  <th className="num">Qty</th>
                  {showRate && <th className="num">Amount</th>}
                  {!cfg.fixed && <th className="w-8"></th>}
                </tr>
              </thead>
              <tbody>
                {lines.map((l, idx) => {
                  const it = itemById.get(l.itemId);
                  const q = qtyOf(l);
                  const avail = l.itemId ? available(l.itemId) : null;
                  const short =
                    avail !== null &&
                    (kind === "sales_order" || kind === "sales_invoice" || kind === "stock_transfer" || (kind === "stock_adjustment" && l.dir === "remove")) &&
                    q > avail;
                  const lockedItem = cfg.fixed || l.sourceId !== null;
                  const showStock = !rep && avail !== null && kind !== "purchase_order" && kind !== "grn";
                  return (
                    <tr key={l.key} className="group">
                      <td className="pt-3.5 text-xs tabular-nums text-muted-foreground">{idx + 1}</td>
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
                            )(e.target.value)
                          }
                        >
                          <option value="">Select item…</option>
                          {!lockedItem && !rep && <option value={ADD}>{QUICK.items.option}</option>}
                          {lists.items.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.name} ({i.code})
                            </option>
                          ))}
                        </select>
                        {it && (
                          <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                            {it.pcs_per_carton > 1 && <Chip>{it.pcs_per_carton} pcs/ctn</Chip>}
                            {showStock && <Chip tone={avail! <= 0 || short ? "red" : "green"}>In stock: {fmtQty(avail!, it.pcs_per_carton)}</Chip>}
                            {l.maxQty !== null && <Chip>Can return: {fmtQty(l.maxQty, it.pcs_per_carton)}</Chip>}
                            {it.has_batch && <Chip>Batch tracked</Chip>}
                            {hasFree && <MarginChip buy={Number(l.rate) || 0} sell={it.sell_rate} paid={paidOf(l)} free={freeOf(l)} />}
                          </div>
                        )}
                      </td>
                      {kind === "stock_adjustment" && (
                        <td>
                          <select className="input" value={l.dir} onChange={(e) => patch(l.key, { dir: e.target.value as Line["dir"] })}>
                            <option value="add">+ Add</option>
                            <option value="remove">− Remove</option>
                          </select>
                        </td>
                      )}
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
                      <td>
                        <input
                          className="input min-w-16 text-right tabular-nums"
                          inputMode="numeric"
                          placeholder="0"
                          value={l.pcs}
                          onChange={(e) => patch(l.key, { pcs: e.target.value.replace(/\D/g, "") })}
                        />
                      </td>
                      {hasFree && (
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
                      )}
                      {kind === "grn" && (
                        <td>
                          <input
                            className="input min-w-16 text-right tabular-nums"
                            inputMode="numeric"
                            placeholder="0"
                            value={l.rejected}
                            onChange={(e) => patch(l.key, { rejected: e.target.value.replace(/\D/g, "") })}
                          />
                        </td>
                      )}
                      {(showRate || kind === "stock_adjustment") && (
                        <td>
                          <input
                            className="input min-w-24 text-right tabular-nums"
                            inputMode="decimal"
                            disabled={rep || (kind === "stock_adjustment" && l.dir === "remove")}
                            placeholder={kind === "stock_adjustment" ? "auto" : "0"}
                            value={l.rate}
                            onChange={(e) => patch(l.key, { rate: e.target.value })}
                          />
                          {it && it.pcs_per_carton > 1 && Number(l.rate) > 0 && (
                            <div className="mt-1 text-right text-xs text-muted-foreground">{fmtMoney(Number(l.rate) * it.pcs_per_carton)}/ctn</div>
                          )}
                        </td>
                      )}
                      {(kind === "grn" || kind === "stock_adjustment") && (
                        <td>
                          {it?.has_batch && (kind === "grn" || l.dir === "add") ? (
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
                                <input
                                  type="date"
                                  className={`input w-36 ${tried && batchMissing(l).exp ? "border-red-400 bg-red-50" : ""}`}
                                  aria-label="Expiry date (required)"
                                  aria-invalid={tried && batchMissing(l).exp}
                                  value={l.expiry}
                                  onChange={(e) => patch(l.key, { expiry: e.target.value })}
                                />
                              </div>
                              <div className={`mt-1 text-xs ${tried && (batchMissing(l).no || batchMissing(l).exp) ? "font-medium text-red-600" : "text-muted-foreground"}`}>
                                {tried && (batchMissing(l).no || batchMissing(l).exp) ? "Batch no. and expiry are required" : "Required · from the carton"}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">{it?.has_batch ? "auto (first expiry)" : "—"}</span>
                          )}
                        </td>
                      )}
                      {poBatchCol && (
                        <td className="pt-3 text-xs text-muted-foreground">
                          {it?.has_batch ? (
                            <span title="Batch no. and expiry come printed on the cartons, so they are entered on the GRN when the goods arrive.">
                              Enter on GRN
                              <br />
                              when goods arrive
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                      )}
                      {kind === "sales_return" && (
                        <td>
                          <select className="input" value={l.condition} onChange={(e) => patch(l.key, { condition: e.target.value as Line["condition"] })}>
                            <option value="good">Good (back to stock)</option>
                            <option value="damaged">Damaged (credit only)</option>
                          </select>
                        </td>
                      )}
                      <td className={`num whitespace-nowrap pt-3.5 ${short ? "font-semibold text-red-600" : "text-foreground"}`}>
                        {q ? (it ? fmtQty(q, it.pcs_per_carton) : q) : <span className="text-muted-foreground/50">—</span>}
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
                        {short && <div className="text-xs font-normal">not enough stock</div>}
                      </td>
                      {showRate && (
                        <td className="num whitespace-nowrap pt-3.5 font-medium">
                          {amountOf(l) ? fmtMoney(amountOf(l)) : <span className="text-muted-foreground/50">—</span>}
                          {freeOf(l) > 0 && !freeTooMany(l) && <div className="text-xs font-normal text-muted-foreground">for {qtyText(l, paidOf(l))} paid only</div>}
                        </td>
                      )}
                      {!cfg.fixed && (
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
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
          {!cfg.fixed && (
            <button
              type="button"
              className="flex w-full items-center gap-1.5 rounded-b-xl border-t border-dashed px-4 py-2.5 text-left text-sm font-medium text-primary transition-colors hover:bg-accent"
              onClick={() => setLines((ls) => [...ls, blankLine()])}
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
      {/* ───── Proof / attachments ───── */}
      {!rep && (
      <section className={SECTION}>
        <SectionHead
          title={`${kind === "receipt" || kind === "supplier_payment" ? "Payment proof" : "Attachments"}${files.length ? ` (${files.length})` : ""}`}
          hint={
            kind === "receipt" || kind === "supplier_payment"
              ? "Optional: cheque photo, bank slip, transfer screenshot. Click a file to preview."
              : "Optional: challan photo, supplier invoice, signed copy. Click a file to preview."
          }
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
            {showRate && (
              <span>
                Total <span className="ml-1 text-lg font-semibold text-foreground tabular-nums">{fmtMoney(total)}</span>
              </span>
            )}
            {noStock && <span className="font-medium text-red-700">Not enough stock: reduce the quantity marked in red to continue.</span>}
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
            {!rep && (
              <button type="button" className="btn" disabled={pending} onClick={() => save(false)}>
                Save as draft
              </button>
            )}
            <button type="button" className="btn-primary px-4" disabled={pending || noStock} title={noStock ? "Not enough stock for one or more items" : undefined} onClick={() => save(true)}>
              {pending && <Loader2Icon className="size-4 animate-spin" />}
              {pending ? "Saving…" : rep ? "Place order" : "Save & Confirm"}
            </button>
          </div>
        </div>
      </div>

      <Modal open={!!quick} title={quick ? (quick.title ?? QUICK[quick.kind].title) : ""} subtitle={quick ? QUICK[quick.kind].subtitle : undefined} onClose={closeQuick}>
        {quick && (
          <MasterForm
            key={quick.kind}
            kind={quick.kind}
            initial={quick.initial ?? null}
            editId={null}
            territories={lists.territories}
            salespersons={lists.salespersons}
            customerTypes={options.customerTypes}
            onSaved={onQuickSaved}
            onCancel={closeQuick}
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

function Chip({ children, tone = "gray" }: { children: ReactNode; tone?: keyof typeof CHIP }) {
  return <span className={`rounded-md px-1.5 py-0.5 font-medium ${CHIP[tone]}`}>{children}</span>;
}
