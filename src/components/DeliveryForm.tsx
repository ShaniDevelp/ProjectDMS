"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { completeDeliveryAction } from "@/app/delivery-actions";
import { SHORT_REASONS } from "@/lib/delivery-meta";
import { fmtMoney, fmtQty } from "@/lib/docs-meta";
import { flashHref } from "./Flash";

type Line = { id: number; item: string; code: string; ppc: number; planned: number; rate: number };

const PAY = [
  ["full", "Paid in full", "Money taken now"],
  ["credit", "Credit", "Shop pays later"],
  ["part", "Part paid", "Some now, rest later"],
] as const;

/** The delivery man's report for one stop: what reached the shop, why not, and the money he took. */
export function DeliveryForm({
  id,
  customer,
  lines,
  kind,
  invoiceNo,
  balance,
}: {
  id: number;
  customer: string;
  lines: Line[];
  /** order = he makes the invoice; invoice = it exists already (stock has left) and he delivers it. */
  kind: "order" | "invoice";
  invoiceNo: string | null;
  /** Invoice stops: what the shop owes on the invoice before he reports anything. */
  balance: number | null;
}) {
  const router = useRouter();
  type DMode = "all" | "returns" | "none";
  const [dmode, setDmode] = useState<DMode>("all");
  /** Per line: why goods came back (only used when some or all of it was not delivered). */
  const [rows, setRows] = useState(() => lines.map(() => ({ reason: "" })));
  /** "Some returned": how much of each line came back. */
  const [rets, setRets] = useState(() => lines.map(() => ({ ctn: "", pcs: "" })));
  const [mode, setMode] = useState<(typeof PAY)[number][0]>("full");
  const [part, setPart] = useState("");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [pending, start] = useTransition();

  const rawRet = (i: number) => (Number(rets[i].ctn) || 0) * lines[i].ppc + (Number(rets[i].pcs) || 0);
  /** Pieces that reached the shop. */
  const qtyOf = (i: number) => (dmode === "all" ? lines[i].planned : dmode === "none" ? 0 : Math.max(0, lines[i].planned - rawRet(i)));
  const patch = (i: number, p: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const patchRet = (i: number, p: Partial<(typeof rets)[number]>) => setRets((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const pickMode = (m: DMode) => {
    setDmode(m);
    setRows(lines.map(() => ({ reason: "" })));
    setError(null);
    setTried(false);
  };

  const delivered = lines.reduce((s, l, i) => s + Math.min(qtyOf(i), l.planned) * l.rate, 0);
  const planned = lines.reduce((s, l) => s + l.planned * l.rate, 0);
  const anything = lines.some((_, i) => qtyOf(i) > 0);
  const isInvoice = kind === "invoice";
  // Order stops: the bill is what he delivers. Invoice stops: the invoice exists, goods that come back reduce what the shop owes.
  const total = isInvoice ? Math.max(0, (balance ?? 0) - (planned - delivered)) : delivered;
  const over = lines.findIndex((l, i) => dmode === "returns" && rawRet(i) > l.planned);
  const short = lines.map((l, i) => qtyOf(i) < l.planned);
  // Invoice already settled (e.g. paid when it was made): nothing to collect.
  const settled = isInvoice && (balance ?? 0) <= 0;
  const paid = !anything || settled ? 0 : mode === "full" ? total : mode === "part" ? Math.min(Number(part) || 0, total) : 0;

  const submit = () =>
    start(async () => {
      setError(null);
      setTried(true);
      if (over >= 0) return setError(`${lines[over].item}: you can't return more than was ordered`);
      const noReason = lines.findIndex((_, i) => short[i] && !rows[i].reason);
      if (noReason >= 0) return setError(`Say why ${lines[noReason].item} was not fully delivered`);
      if (dmode === "returns" && !short.some(Boolean)) return setError("Enter what was returned, or choose “All delivered”");
      if (mode === "part" && !(Number(part) > 0)) return setError("Enter the amount you received");
      const res = await completeDeliveryAction(id, {
        lines: lines.map((l, i) => ({ lineId: l.id, qty: qtyOf(i), reason: short[i] ? rows[i].reason : null })),
        paid,
        method,
        reference: reference || null,
        note: note || null,
      });
      if (!res.ok) return setError(res.error);
      router.push(flashHref("/delivery", anything ? `Delivery to ${customer} saved` : `${customer} marked as not delivered`));
      router.refresh();
    });

  return (
    <div className="space-y-4 pb-28">
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-slate-900">Delivery</h2>
          <p className="text-xs text-slate-500">{isInvoice ? `Invoice ${invoiceNo ?? ""}. ` : ""}Choose what happened.</p>
        </div>
        <div className="grid grid-cols-1 gap-2 border-b border-slate-100 p-3 sm:grid-cols-3" role="radiogroup" aria-label="Delivery result">
          {(
            [
              ["all", "All delivered", "Everything reached the shop", "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/30"],
              ["returns", "Some returned", "Delivered, but some goods came back", "border-amber-500 bg-amber-50 ring-2 ring-amber-500/30"],
              ["none", "Nothing delivered", "Whole order came back", "border-red-500 bg-red-50 ring-2 ring-red-500/30"],
            ] as const
          ).map(([v, title, desc, on]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={dmode === v}
              onClick={() => pickMode(v)}
              className={`relative rounded-lg border p-3 text-left ${dmode === v ? on : "border-slate-200 hover:border-slate-400"}`}
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <span className={`grid h-4 w-4 place-items-center rounded-full border ${dmode === v ? "border-slate-800 bg-slate-800" : "border-slate-300"}`}>
                  {dmode === v && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                </span>
                {title}
              </div>
              <div className="mt-0.5 pl-6 text-xs text-slate-500">{desc}</div>
            </button>
          ))}
        </div>
        <ul className="divide-y divide-slate-100">
          {lines.map((l, i) => (
            <li key={l.id} className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">{l.item}</div>
                  <div className="text-xs text-slate-500">
                    Ordered <b className="text-slate-700">{fmtQty(l.planned, l.ppc)}</b> · {fmtMoney(l.rate)}/pc
                  </div>
                </div>
                <div className="shrink-0 text-right text-sm font-medium tabular-nums">{fmtMoney(qtyOf(i) * l.rate)}</div>
              </div>
              {dmode === "returns" && (
                <div className="mt-2 flex items-end gap-2">
                  {l.ppc > 1 && (
                    <label className="w-24">
                      <span className="label">Cartons returned</span>
                      <input className="input text-right tabular-nums" inputMode="numeric" value={rets[i].ctn} placeholder="0" onChange={(e) => patchRet(i, { ctn: e.target.value.replace(/\D/g, "") })} />
                    </label>
                  )}
                  <label className="w-24">
                    <span className="label">{l.ppc > 1 ? "Loose pcs returned" : "Pieces returned"}</span>
                    <input className="input text-right tabular-nums" inputMode="numeric" value={rets[i].pcs} placeholder="0" onChange={(e) => patchRet(i, { pcs: e.target.value.replace(/\D/g, "") })} />
                  </label>
                  <div className="pb-2 text-xs text-slate-500">= {fmtQty(Math.min(rawRet(i), l.planned), l.ppc)} returned</div>
                </div>
              )}
              {over === i && <p className="mt-1 text-xs font-medium text-red-600">More than was ordered</p>}
              {short[i] && over !== i && (
                <label className="mt-2 block">
                  <span className="label">
                    {fmtQty(l.planned - qtyOf(i), l.ppc)} returned. Why? *
                  </span>
                  <select className={`input ${tried && !rows[i].reason ? "border-red-400 bg-red-50" : ""}`} value={rows[i].reason} onChange={(e) => patch(i, { reason: e.target.value })}>
                    <option value="">Choose a reason…</option>
                    {Object.entries(SHORT_REASONS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </li>
          ))}
        </ul>
      </section>

      {anything && settled && (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <b>Payment status: Paid.</b> This invoice is already fully paid, so there is nothing to collect.
        </p>
      )}
      {anything && !settled && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <h2 className="text-sm font-semibold text-slate-900">Payment status</h2>
            <p className="text-xs text-slate-500">{isInvoice ? "How much did the shop pay you? It is recorded against this invoice." : "How much did the shop pay you for this delivery?"}</p>
          </div>
          <div className="space-y-3 p-4">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment">
              {PAY.map(([v, title, desc]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={mode === v}
                  onClick={() => setMode(v)}
                  className={`rounded-lg border p-2.5 text-left sm:p-3 ${mode === v ? "border-sky-500 bg-sky-50 ring-2 ring-sky-500/30" : "border-slate-200 hover:border-sky-300"}`}
                >
                  <div className="text-sm font-semibold text-slate-900">{title}</div>
                  <div className="hidden text-xs text-slate-500 sm:block">{desc}</div>
                </button>
              ))}
            </div>
            {mode !== "credit" && (
              <div className="grid gap-3 sm:grid-cols-3">
                <label>
                  <span className="label">Amount received</span>
                  {mode === "full" ? (
                    <div className="input bg-slate-50 font-semibold tabular-nums">{fmtMoney(total)}</div>
                  ) : (
                    <input className="input font-semibold tabular-nums" inputMode="decimal" placeholder="0" value={part} onChange={(e) => setPart(e.target.value.replace(/[^0-9.]/g, ""))} />
                  )}
                </label>
                <label>
                  <span className="label">Method</span>
                  <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="cash">Cash</option>
                    <option value="bank">Bank transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </label>
                <label>
                  <span className="label">Reference (cheque / txn no.)</span>
                  <input className="input" placeholder="Optional" value={reference} onChange={(e) => setReference(e.target.value)} />
                </label>
              </div>
            )}
            {mode === "part" && Number(part) > total && total > 0 && <p className="text-xs font-medium text-red-600">That is more than the bill ({fmtMoney(total)}). Choose “Paid in full” instead.</p>}
            <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-md bg-slate-50 px-3 py-2 text-sm">
              <span className="text-slate-500">
                {isInvoice ? "Shop owes" : "Bill"} <b className="tabular-nums text-slate-800">{fmtMoney(total)}</b>
              </span>
              <span className="text-slate-500">
                Received <b className="tabular-nums text-emerald-700">{fmtMoney(paid)}</b>
              </span>
              <span className="text-slate-500">
                Shop still owes <b className="tabular-nums text-amber-700">{fmtMoney(Math.max(0, total - paid))}</b>
              </span>
            </div>
          </div>
        </section>
      )}

      {isInvoice && anything && planned - delivered > 0 && (
        <section className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="font-semibold">Returned goods: {fmtMoney(planned - delivered)}</div>
          <ul className="mt-1 list-disc pl-5">
            {lines.map((l, i) =>
              short[i] ? (
                <li key={l.id}>
                  {l.item}: {fmtQty(l.planned - Math.min(qtyOf(i), l.planned), l.ppc)}
                  {rows[i].reason ? ` · ${SHORT_REASONS[rows[i].reason as keyof typeof SHORT_REASONS]}` : ""}
                </li>
              ) : null,
            )}
          </ul>
          <p className="mt-1 text-xs">This is saved as a Sales Return against the invoice. The invoice is reduced and the goods go back to stock (damaged ones are only credited).</p>
        </section>
      )}
      {isInvoice && !anything && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-600">Nothing is changed on the invoice. The office will be told and can send it out again.</p>
      )}

      <label className="block">
        <span className="label">Note for the office (optional)</span>
        <input className="input" placeholder={anything ? "Anything the admin should know" : "Why was nothing delivered? *"} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="text-sm text-slate-500">
            {anything ? (
              <>
                {isInvoice ? "Shop owes" : "Bill"} <b className="text-lg font-semibold tabular-nums text-slate-900">{fmtMoney(total)}</b>
                {delivered < planned && <span className="ml-2 text-xs text-amber-700">{fmtMoney(planned - delivered)} short</span>}
              </>
            ) : (
              <span className="font-medium text-red-700">Nothing delivered</span>
            )}
          </div>
          <button type="button" className="btn-primary px-5 py-2.5 text-base" disabled={pending} onClick={submit}>
            {pending ? "Saving…" : anything ? "Confirm delivery" : "Mark not delivered"}
          </button>
        </div>
      </div>
    </div>
  );
}
