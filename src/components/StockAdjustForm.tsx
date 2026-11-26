"use client";

import { ArrowRightIcon, CheckIcon, CircleAlertIcon, Loader2Icon, MinusIcon, PlusIcon, TriangleAlertIcon, TruckIcon, WarehouseIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createDocAction } from "@/app/actions";
import { docHref, fmtMoney, fmtQty } from "@/lib/docs-meta";
import { toast } from "@/lib/toast";
import type { FormOptions } from "@/server/queries";
import { PendingAttachments, uploadFiles } from "./Attachments";
import { MasterForm } from "./MasterForm";
import { Modal } from "./Modal";

type Reason = "opening" | "damage" | "expiry" | "other";
/** add = type how much comes in · remove = how much goes out. */
type Mode = "add" | "remove";

/** Two choices only. Removing asks for a short reason so the record says why. */
const REMOVE_WHY: { v: Exclude<Reason, "opening">; label: string }[] = [
  { v: "damage", label: "Damaged / broken" },
  { v: "expiry", label: "Expired" },
  { v: "other", label: "Other" },
];

type ItemOpt = FormOptions["items"][number];
type Place = FormOptions["warehouses"][number];

type Line = {
  key: number;
  itemId: string;
  ctn: string;
  pcs: string;
  rate: string;
  batchNo: string;
  expiry: string;
  batchId: string; // for removals: "" = automatic (earliest expiry first)
};

let seq = 1;
const blank = (p: Partial<Line> = {}): Line => ({ key: seq++, itemId: "", ctn: "", pcs: "", rate: "", batchNo: "", expiry: "", batchId: "", ...p });

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const signed = (q: number, ppc: number) => (q > 0 ? `+${fmtQty(q, ppc)}` : q < 0 ? `−${fmtQty(-q, ppc)}` : "no change");

export type AdjustInitial = { reason?: string; warehouseId?: string; itemId?: string; batchId?: string };

export function StockAdjustForm({ options, initial }: { options: FormOptions; initial: AdjustInitial }) {
  const router = useRouter();
  const [items, setItems] = useState(options.items);
  const [places, setPlaces] = useState(options.warehouses);
  const itemById = useMemo(() => new Map(items.map((i) => [String(i.id), i])), [items]);

  // Links from other pages may still say "damage", "expiry", "other" (remove) or "opening" (add).
  const [mode, setMode] = useState<Mode | null>(initial.reason === "opening" ? "add" : ["damage", "expiry", "other"].includes(initial.reason ?? "") ? "remove" : null);
  const [why, setWhy] = useState<Exclude<Reason, "opening">>(initial.reason === "expiry" || initial.reason === "other" ? initial.reason : "damage");
  const reason: Reason | null = mode === "add" ? "opening" : mode === "remove" ? why : null;

  const [placeId, setPlaceId] = useState(() =>
    initial.warehouseId && places.some((p) => String(p.id) === initial.warehouseId) ? initial.warehouseId : places.filter((p) => p.kind !== "van").length === 1 ? String(places.find((p) => p.kind !== "van")!.id) : "",
  );
  const [date, setDate] = useState(localToday);
  const [remarks, setRemarks] = useState("");

  const stockOf = (itemId: string) => Number(options.stock.find((s) => String(s.item_id) === itemId && String(s.warehouse_id) === placeId)?.qty ?? 0);
  const batchesOf = (itemId: string) => options.batches.filter((b) => String(b.item_id) === itemId && String(b.warehouse_id) === placeId);

  const [lines, setLines] = useState<Line[]>(() => {
    if (!initial.itemId) return [blank()];
    const b = initial.batchId ? options.batches.find((x) => String(x.id) === initial.batchId) : undefined;
    const ppc = options.items.find((i) => String(i.id) === initial.itemId)?.pcs_per_carton ?? 1;
    const q = b?.qty ?? 0;
    return [
      blank({
        itemId: initial.itemId,
        batchId: b ? String(b.id) : "",
        // Writing off a specific batch: start with all of it.
        ctn: b && ppc > 1 ? String(Math.floor(q / ppc) || "") : "",
        pcs: b ? String(ppc > 1 ? q % ppc || "" : q || "") : "",
      }),
    ];
  });
  const patch = (key: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  /** What each line will do to stock. `change` null = nothing typed yet. */
  const calc = (l: Line) => {
    const it = itemById.get(l.itemId);
    const ppc = it?.pcs_per_carton ?? 1;
    const typed = l.ctn !== "" || l.pcs !== "";
    const entered = (Number(l.ctn) || 0) * ppc + (Number(l.pcs) || 0);
    const now = l.itemId && placeId ? stockOf(l.itemId) : 0;
    let change: number | null = null;
    if (it && typed && mode) {
      change = mode === "add" ? entered : -entered;
    }
    const batch = l.batchId ? options.batches.find((b) => String(b.id) === l.batchId) : undefined;
    const after = change === null ? null : now + change;
    let problem: string | null = null;
    if (change !== null && change < 0 && after! < 0) problem = `Only ${fmtQty(now, ppc)} here. You can’t remove more than that.`;
    else if (change !== null && change < 0 && batch && -change > batch.qty) problem = `Batch ${batch.batch_no} has only ${fmtQty(batch.qty, ppc)}.`;
    else if (typed && entered === 0) problem = "Enter a quantity above 0.";
    return { it, ppc, now, change, after, problem };
  };

  const used = lines.map((l) => ({ l, c: calc(l) })).filter((x) => x.c.it && x.c.change !== null && x.c.change !== 0);
  const problems = lines.map(calc).filter((c) => c.problem).length;
  const addedPcs = used.reduce((s, x) => s + Math.max(0, x.c.change!), 0);
  const removedPcs = used.reduce((s, x) => s + Math.max(0, -x.c.change!), 0);

  // ───── quick add (item / place) ─────
  const [quick, setQuick] = useState<null | { kind: "items" | "warehouses"; lineKey?: number; van?: boolean }>(null);
  const closeQuick = useCallback(() => setQuick(null), []);
  const onQuickSaved = (row: Record<string, unknown>) => {
    if (!quick) return;
    const id = Number(row.id);
    if (quick.kind === "items") {
      const opt: ItemOpt = {
        id,
        name: String(row.name ?? ""),
        code: String(row.code ?? ""),
        pcs_per_carton: Number(row.pcsPerCarton) || 1,
        has_batch: Boolean(row.hasBatch),
        buy_rate: Number(row.buyRate) || 0,
        sell_rate: Number(row.sellRate) || 0,
      };
      setItems((xs) => [...xs, opt].sort((a, b) => a.name.localeCompare(b.name)));
      if (quick.lineKey) patch(quick.lineKey, { itemId: String(id), batchId: "" });
    } else {
      const p: Place = { id, name: String(row.name ?? ""), kind: String(row.kind ?? "godown") };
      setPlaces((xs) => [...xs, p]);
      setPlaceId(String(id));
    }
    setQuick(null);
  };

  // ───── save ─────
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [pending, start] = useTransition();
  /** Shows the problem inline (above the sticky bar) and as a toast, since the inline box may be off screen. */
  const fail = (msg: string) => {
    toast.error(msg);
    setError(msg);
  };
  const save = (submit: boolean) => {
    setError(null);
    if (!reason) return fail("Step 1: choose Add stock or Remove stock.");
    if (!placeId) return fail("Step 2: choose where the stock is.");
    if (problems) return fail("Fix the lines marked in red first.");
    setTried(true);
    const noBatch = used.filter(({ l, c }) => c.change! > 0 && itemById.get(l.itemId)?.has_batch && (!l.batchNo.trim() || !l.expiry));
    if (noBatch.length)
      return fail(
        `Enter the batch no. and expiry date for: ${noBatch.map(({ l }) => itemById.get(l.itemId)?.name).join(", ")}. These items are batch tracked.`,
      );
    if (!used.length)
      return fail("Step 3: pick an item and type a quantity.");
    const payload = {
      date,
      remarks: remarks || null,
      warehouseId: placeId,
      reason,
      lines: used.map(({ l, c }) => {
        const adding = c.change! > 0;
        return {
          itemId: l.itemId,
          qtyChange: c.change,
          rate: adding ? Number(l.rate) || 0 : 0,
          batchNo: adding ? l.batchNo || null : null,
          expiryDate: adding ? l.expiry || null : null,
          batchId: !adding && l.batchId ? l.batchId : null,
        };
      }),
    };
    start(async () => {
      const res = await createDocAction("stock_adjustment", payload, submit);
      if (!res.ok && !res.id) return fail(res.error);
      const failed = res.id && files.length ? await uploadFiles("stock_adjustment", res.id, files) : [];
      const msgs = [...(!res.ok ? [res.error] : []), ...(failed.length ? [`Saved, but some files did not upload: ${failed.join("; ")}`] : [])];
      // With problems the ?err= flash shows a warning toast on the next page; otherwise confirm here.
      if (!msgs.length) toast.success(submit ? "Stock updated" : "Stock adjustment saved as draft");
      router.push(msgs.length ? `${docHref("stock_adjustment", res.id!)}?err=${encodeURIComponent(msgs.join(" "))}` : docHref("stock_adjustment", res.id!));
    });
  };

  const place = places.find((p) => String(p.id) === placeId);
  const godowns = places.filter((p) => p.kind !== "van");
  // Removing or counting: show items that are actually here first.
  const sortedItems = useMemo(() => {
    if (mode !== "remove" || !placeId) return items;
    const here = (i: ItemOpt) => (options.stock.some((s) => s.item_id === i.id && String(s.warehouse_id) === placeId && Number(s.qty) > 0) ? 0 : 1);
    return [...items].sort((a, b) => here(a) - here(b) || a.name.localeCompare(b.name));
  }, [items, mode, placeId, options.stock]);

  const qtyLabel = mode === "add" ? "Quantity to add" : "Quantity to remove";

  return (
    <div className="max-w-4xl space-y-4 pb-28">
      {/* ───── 1. Add or remove ───── */}
      <Step n={1} title="What do you want to do?" done={!!mode}>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ["add", PlusIcon, "Add stock", "Goods came in: opening stock or goods you found.", "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/30", "bg-emerald-600"],
              ["remove", MinusIcon, "Remove stock", "Goods that are damaged, expired or lost.", "border-red-500 bg-red-50 ring-2 ring-red-500/30", "bg-red-600"],
            ] as const
          ).map(([m, Sign, title, desc, on, dot]) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`flex items-center gap-3 rounded-xl border p-4 text-left shadow-xs transition-all outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.99] ${mode === m ? on : "bg-card hover:border-foreground/30 hover:bg-muted/40"}`}
            >
              <span className={`flex size-10 shrink-0 items-center justify-center rounded-full text-white transition-colors ${mode === m ? dot : "bg-muted-foreground/40"}`}>
                <Sign className="size-5" strokeWidth={2.5} aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-base font-semibold text-foreground">{title}</span>
                <span className="block text-xs text-muted-foreground">{desc}</span>
              </span>
              {mode === m && <CheckIcon className={`ml-auto size-5 shrink-0 ${m === "add" ? "text-emerald-600" : "text-red-600"}`} aria-hidden />}
            </button>
          ))}
        </div>
        {mode === "remove" && (
          <div className="mt-4 animate-in fade-in-0 slide-in-from-top-1">
            <div className="label">Why is it removed?</div>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Why is it removed">
              {REMOVE_WHY.map((w) => (
                <button
                  key={w.v}
                  type="button"
                  role="radio"
                  aria-checked={why === w.v}
                  onClick={() => setWhy(w.v)}
                  className={`rounded-full border px-3.5 py-1.5 text-sm font-medium shadow-xs transition-colors ${why === w.v ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground hover:border-sky-400 hover:bg-muted/40"}`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </Step>

      {/* ───── 2. Place ───── */}
      <Step n={2} title="Where is the stock?" done={!!placeId}>
        <div className="space-y-3">
          <PlaceGroup label="Warehouses" places={godowns} value={placeId} onPick={setPlaceId} onAdd={() => setQuick({ kind: "warehouses", van: false })} />
          <div className="grid gap-3 border-t pt-3 sm:grid-cols-[180px_1fr]">
            <div>
              <label className="label">Date</label>
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <label className="label">Note (optional)</label>
              <input className="input" placeholder="e.g. Rats damaged 3 cartons in store room" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </div>
          </div>
        </div>
      </Step>

      {/* ───── 3. Items ───── */}
      <Step n={3} title="Which items?" done={used.length > 0} disabled={!reason || !placeId} disabledHint="Choose Add or Remove, and where the stock is, first.">
        <div className="space-y-3">
          {lines.map((l, idx) => {
            const c = calc(l);
            const it = c.it;
            const adding = mode === "add";
            const removing = mode === "remove";
            const bs = it?.has_batch ? batchesOf(l.itemId) : [];
            return (
              <div key={l.key} className={`rounded-xl border p-3 shadow-xs transition-colors animate-in fade-in-0 ${c.problem ? "border-red-300 bg-red-50/40" : "bg-card"}`}>
                <div className="flex items-start gap-2 sm:gap-3">
                  <div className="mt-7 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">{idx + 1}</div>
                  <div className="min-w-0 flex-1 space-y-3">
                    {/* Item */}
                    <div>
                      <div>
                        <label className="label">Item</label>
                        <select
                          className="input"
                          value={l.itemId}
                          onChange={(e) =>
                            e.target.value === "__add__"
                              ? setQuick({ kind: "items", lineKey: l.key })
                              : patch(l.key, { itemId: e.target.value, batchId: "", rate: "" })
                          }
                        >
                          <option value="">Select item…</option>
                          <option value="__add__">+ Add new item…</option>
                          {sortedItems.map((i) => {
                            const q = placeId ? stockOf(String(i.id)) : 0;
                            return (
                              <option key={i.id} value={i.id}>
                                {i.name} ({i.code}){placeId ? ` — ${q ? fmtQty(q, i.pcs_per_carton) : "none"} here` : ""}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    </div>

                    {it && (
                      <>
                        {/* Quantity */}
                        <div className="flex flex-wrap items-end gap-3">
                          <div>
                            <label className="label">{qtyLabel}</label>
                            <div className="flex items-center gap-2">
                              {it.pcs_per_carton > 1 && (
                                <QtyBox value={l.ctn} unit="ctn" onChange={(v) => patch(l.key, { ctn: v })} />
                              )}
                              <QtyBox value={l.pcs} unit="pcs" onChange={(v) => patch(l.key, { pcs: v })} />
                            </div>
                          </div>
                          <div className="pb-2.5 text-xs text-muted-foreground">
                            {it.pcs_per_carton > 1 ? `1 ctn = ${it.pcs_per_carton} pcs` : "Sold by piece"}
                          </div>
                        </div>

                        {/* Batch — only for batch-tracked items */}
                        {it.has_batch && adding && (
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <label className="label">Batch no. *</label>
                              <input
                                className={`input ${tried && !l.batchNo.trim() ? "border-red-400 bg-red-50" : ""}`}
                                placeholder="As printed on the carton"
                                aria-invalid={tried && !l.batchNo.trim()}
                                value={l.batchNo}
                                onChange={(e) => patch(l.key, { batchNo: e.target.value })}
                              />
                            </div>
                            <div>
                              <label className="label">Expiry date *</label>
                              <input
                                type="date"
                                className={`input ${tried && !l.expiry ? "border-red-400 bg-red-50" : ""}`}
                                aria-invalid={tried && !l.expiry}
                                value={l.expiry}
                                onChange={(e) => patch(l.key, { expiry: e.target.value })}
                              />
                            </div>
                          </div>
                        )}
                        {it.has_batch && removing && (
                          <div>
                            <label className="label">From which batch?</label>
                            <select className="input" value={l.batchId} onChange={(e) => patch(l.key, { batchId: e.target.value })}>
                              <option value="">Automatic — earliest expiry first</option>
                              {bs.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.batch_no} · {b.expiry_date ?? "no expiry"} · {fmtQty(b.qty, it.pcs_per_carton)}
                                  {b.days_left !== null && b.days_left < 0 ? " · EXPIRED" : ""}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {/* Cost — only matters when new stock comes in */}
                        {adding && reason === "opening" && (
                          <div className="max-w-xs">
                            <label className="label">Cost per piece (optional)</label>
                            <input
                              className="input text-right tabular-nums"
                              inputMode="decimal"
                              placeholder={`${fmtMoney(it.buy_rate)} (buy rate)`}
                              value={l.rate}
                              onChange={(e) => patch(l.key, { rate: e.target.value })}
                            />
                          </div>
                        )}

                        {/* Before → after */}
                        <Preview now={c.now} change={c.change} after={c.after} ppc={c.ppc} place={place?.name ?? ""} problem={c.problem} />
                      </>
                    )}
                  </div>
                  {lines.length > 1 && (
                    <button
                      type="button"
                      title="Remove this line"
                      aria-label="Remove this line"
                      className="mt-6 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600"
                      onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                    >
                      <XIcon className="size-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <button
            type="button"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-2.5 text-sm font-medium text-sky-700 transition-colors hover:border-sky-400 hover:bg-sky-50/50"
            onClick={() => setLines((ls) => [...ls, blank()])}
          >
            <PlusIcon className="size-4" />
            Add another item
          </button>
        </div>
      </Step>

      {/* ───── 4. Proof ───── */}
      <Step n={4} title="Photo or document (optional)" done={files.length > 0} optional>
        <p className="mb-2 text-xs text-muted-foreground">For example a photo of the damaged goods, or the count sheet.</p>
        <PendingAttachments files={files} onChange={setFiles} />
      </Step>

      {error && (
        <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 animate-in fade-in-0 slide-in-from-top-1">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      {/* ───── Sticky bar ───── */}
      <div className="no-print sticky bottom-0 z-10 -mx-4 border-t bg-background/90 px-4 py-3 shadow-[0_-4px_12px_-8px_rgb(0_0_0/0.15)] backdrop-blur md:-mx-8 md:px-8">
        <div className="flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {used.length === 0 ? (
              <span className="text-muted-foreground">Nothing to change yet</span>
            ) : (
              <>
                <span className="text-muted-foreground">
                  {used.length} item{used.length === 1 ? "" : "s"}
                  {place ? ` at ${place.name}` : ""}:
                </span>
                {addedPcs > 0 && <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-medium text-emerald-800">+{addedPcs} pcs in</span>}
                {removedPcs > 0 && <span className="rounded-full bg-red-100 px-2.5 py-0.5 font-medium text-red-700">−{removedPcs} pcs out</span>}
              </>
            )}
            {problems > 0 && <span className="font-medium text-red-700">· {problems} line{problems === 1 ? "" : "s"} need fixing</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={docHref("stock_adjustment")} className="btn">
              Cancel
            </Link>
            <button type="button" className="btn" disabled={pending} onClick={() => save(false)}>
              Save as draft
            </button>
            <button type="button" className="btn-primary px-4" disabled={pending} onClick={() => save(true)}>
              {pending && <Loader2Icon className="animate-spin" />}
              {pending ? "Saving…" : "Update stock"}
            </button>
          </div>
        </div>
      </div>

      <Modal
        open={!!quick}
        title={quick?.kind === "items" ? "New item" : quick?.van ? "New van" : "New warehouse"}
        subtitle={quick?.kind === "items" ? "Saved to Setup → Items and selected on this line." : "Saved to Setup → Warehouses & Vans and selected here."}
        onClose={closeQuick}
      >
        {quick && (
          <MasterForm
            key={`${quick.kind}-${quick.van}`}
            kind={quick.kind}
            initial={quick.kind === "warehouses" ? { kind: quick.van ? "van" : "godown" } : null}
            editId={null}
            territories={options.territories}
            salespersons={options.salespersons}
            onSaved={onQuickSaved}
            onCancel={closeQuick}
          />
        )}
      </Modal>
    </div>
  );
}

function Step({
  n,
  title,
  done,
  optional,
  disabled,
  disabledHint,
  children,
}: {
  n: number;
  title: string;
  done: boolean;
  optional?: boolean;
  disabled?: boolean;
  disabledHint?: string;
  children: ReactNode;
}) {
  return (
    <section className={`rounded-xl border bg-card text-card-foreground shadow-xs transition-opacity ${disabled ? "opacity-60" : ""}`}>
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <span
          className={`flex size-7 items-center justify-center rounded-full text-sm font-semibold transition-colors ${
            done ? "bg-emerald-500 text-white" : "bg-foreground text-background"
          }`}
        >
          {done ? <CheckIcon className="size-4" strokeWidth={3} aria-label="Done" /> : n}
        </span>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {optional && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">optional</span>}
      </div>
      <div className="p-4">{disabled ? <p className="text-sm text-muted-foreground">{disabledHint}</p> : children}</div>
    </section>
  );
}

function PlaceGroup({
  label,
  places,
  value,
  onPick,
  onAdd,
}: {
  label: string;
  places: Place[];
  value: string;
  onPick: (id: string) => void;
  onAdd: () => void;
}) {
  const Icon = label === "Vans" ? TruckIcon : WarehouseIcon;
  return (
    <div>
      <div className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</div>
      <div className="flex flex-wrap gap-2">
        {places.map((p) => {
          const on = String(p.id) === value;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              onClick={() => onPick(String(p.id))}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium shadow-xs transition-all outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${
                on ? "border-sky-500 bg-sky-50 text-sky-900 ring-2 ring-sky-500/30" : "bg-card text-foreground hover:border-sky-300 hover:bg-muted/40"
              }`}
            >
              <Icon className={`size-4 ${on ? "text-sky-600" : "text-muted-foreground"}`} aria-hidden />
              {p.name}
              {on && <CheckIcon className="size-4 text-sky-600" aria-hidden />}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-sky-400 hover:text-sky-700"
        >
          <PlusIcon className="size-4" aria-hidden />
          New {label === "Vans" ? "van" : "warehouse"}
        </button>
      </div>
    </div>
  );
}

function QtyBox({ value, unit, onChange }: { value: string; unit: string; onChange: (v: string) => void }) {
  return (
    <div className="flex h-10 items-center overflow-hidden rounded-md border border-input bg-card shadow-xs transition-shadow focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/40">
      <input
        className="w-16 bg-transparent px-2.5 text-right text-base font-semibold tabular-nums outline-none sm:w-20"
        inputMode="numeric"
        placeholder="0"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      />
      <span className="flex h-full items-center border-l bg-muted px-2.5 text-sm text-muted-foreground">{unit}</span>
    </div>
  );
}

function Preview({
  now,
  change,
  after,
  ppc,
  place,
  problem,
}: {
  now: number;
  change: number | null;
  after: number | null;
  ppc: number;
  place: string;
  problem: string | null;
}) {
  if (problem)
    return (
      <div role="alert" className="flex items-start gap-2 rounded-md bg-red-100 px-3 py-2 text-sm font-medium text-red-800 animate-in fade-in-0">
        <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>{problem}</span>
      </div>
    );
  const tone = change === null || change === 0 ? "bg-muted/40" : change > 0 ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50";
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border px-3 py-2 text-sm transition-colors ${tone}`}>
      <span className="text-muted-foreground">
        Now at {place}: <b className="text-foreground">{fmtQty(now, ppc)}</b>
      </span>
      {change !== null && (
        <>
          <span className={`font-semibold ${change > 0 ? "text-emerald-700" : change < 0 ? "text-red-700" : "text-muted-foreground"}`}>{signed(change, ppc)}</span>
          <ArrowRightIcon className="size-4 text-muted-foreground/70" aria-hidden />
          <span className="text-muted-foreground">
            After: <b className="text-foreground">{fmtQty(after!, ppc)}</b>
          </span>
        </>
      )}
    </div>
  );
}
