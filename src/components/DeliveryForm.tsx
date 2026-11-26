"use client";

import { BanknoteIcon, CheckIcon, CircleAlertIcon, CircleCheckIcon, CircleXIcon, ClockIcon, CoinsIcon, InfoIcon, Loader2Icon, PackageCheckIcon, PackageXIcon, Undo2Icon, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { completeDeliveryAction } from "@/app/delivery-actions";
import { SHORT_REASONS } from "@/lib/delivery-meta";
import { fmtMoney, fmtQty } from "@/lib/docs-meta";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { flashHref } from "./Flash";

type Line = { id: number; item: string; code: string; ppc: number; planned: number; rate: number };

const PAY = [
  ["full", "Paid in full", "Money taken now"],
  ["credit", "Credit", "Shop pays later"],
  ["part", "Part paid", "Some now, rest later"],
] as const;

const PAY_ICON: Record<(typeof PAY)[number][0], LucideIcon> = { full: BanknoteIcon, credit: ClockIcon, part: CoinsIcon };

/** Colour per choice: selected look (border/bg/ring), icon chip and check mark. */
const TONE = {
  green: { on: "border-emerald-500 bg-emerald-50 ring-emerald-500/30 dark:bg-emerald-500/10", chip: "bg-emerald-600 text-white", check: "bg-emerald-600" },
  amber: { on: "border-amber-500 bg-amber-50 ring-amber-500/30 dark:bg-amber-500/10", chip: "bg-amber-500 text-white", check: "bg-amber-500" },
  red: { on: "border-red-500 bg-red-50 ring-red-500/30 dark:bg-red-500/10", chip: "bg-red-600 text-white", check: "bg-red-600" },
  blue: { on: "border-sky-500 bg-sky-50 ring-sky-500/30 dark:bg-sky-500/10", chip: "bg-sky-600 text-white", check: "bg-sky-600" },
} as const;

/** One big tappable radio card. The selected one gets a thick coloured border, tint, ring and a check mark. */
function Choice({
  selected,
  onPick,
  icon: Icon,
  title,
  desc,
  tone,
  compact,
}: {
  selected: boolean;
  onPick: () => void;
  icon: LucideIcon;
  title: string;
  desc: string;
  tone: keyof typeof TONE;
  /** Payment row: three across on a phone, so the description hides until sm. */
  compact?: boolean;
}) {
  const t = TONE[tone];
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onPick}
      className={cn(
        "relative flex min-h-14 w-full rounded-xl border-2 text-left transition-all outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.98]",
        compact ? "flex-col items-start gap-1.5 p-2.5 sm:p-3" : "items-center gap-3 p-3",
        selected ? cn(t.on, "shadow-sm ring-4") : "border-border bg-card hover:border-muted-foreground/40 hover:bg-accent/50",
      )}
    >
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg transition-colors", selected ? t.chip : "bg-muted text-muted-foreground")}>
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm font-semibold", selected ? "text-foreground" : "text-foreground/90")}>{title}</span>
        <span className={cn("block text-xs text-muted-foreground", compact && "hidden sm:block")}>{desc}</span>
      </span>
      <span
        aria-hidden
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-full border-2 transition-all",
          compact && "absolute top-2 right-2",
          selected ? cn("border-transparent text-white", t.check) : "border-muted-foreground/30",
        )}
      >
        {selected && <CheckIcon className="size-3.5" strokeWidth={3} />}
      </span>
    </button>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <div className="border-b px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
      </div>
      {children}
    </section>
  );
}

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

  /** Validation / server error: shown inline and as a toast. */
  const fail = (msg: string) => {
    setError(msg);
    toast.error(msg);
  };

  const submit = () =>
    start(async () => {
      setError(null);
      setTried(true);
      if (over >= 0) return fail(`${lines[over].item}: you can't return more than was ordered`);
      const noReason = lines.findIndex((_, i) => short[i] && !rows[i].reason);
      if (noReason >= 0) return fail(`Say why ${lines[noReason].item} was not fully delivered`);
      if (dmode === "returns" && !short.some(Boolean)) return fail("Enter what was returned, or choose “All delivered”");
      if (mode === "part" && !(Number(part) > 0)) return fail("Enter the amount you received");
      const res = await completeDeliveryAction(id, {
        lines: lines.map((l, i) => ({ lineId: l.id, qty: qtyOf(i), reason: short[i] ? rows[i].reason : null })),
        paid,
        method,
        reference: reference || null,
        note: note || null,
      });
      if (!res.ok) return fail(res.error);
      // The success toast ("Delivery completed") comes from the flash message on /delivery (no second toast here).
      router.push(flashHref("/delivery", anything ? `Delivery completed · ${customer}` : `${customer} marked as not delivered`));
      router.refresh();
    });

  return (
    <div className="space-y-4 pb-32">
      <Section title="Delivery" subtitle={`${isInvoice ? `Invoice ${invoiceNo ?? ""}. ` : ""}Choose what happened.`}>
        <div className="grid grid-cols-1 gap-2.5 border-b p-3 sm:grid-cols-3" role="radiogroup" aria-label="Delivery result">
          {(
            [
              ["all", "All delivered", "Everything reached the shop", CircleCheckIcon, "green"],
              ["returns", "Some returned", "Delivered, but some goods came back", Undo2Icon, "amber"],
              ["none", "Nothing delivered", "Whole order came back", CircleXIcon, "red"],
            ] as const
          ).map(([v, title, desc, icon, tone]) => (
            <Choice key={v} selected={dmode === v} onPick={() => pickMode(v)} icon={icon} title={title} desc={desc} tone={tone} />
          ))}
        </div>
        <ul className="divide-y">
          {lines.map((l, i) => (
            <li key={l.id} className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-foreground">{l.item}</div>
                  <div className="text-xs text-muted-foreground">
                    Ordered <b className="text-foreground/80">{fmtQty(l.planned, l.ppc)}</b> · {fmtMoney(l.rate)}/pc
                  </div>
                </div>
                <div className={cn("shrink-0 text-right text-sm font-semibold tabular-nums", qtyOf(i) < l.planned && "text-amber-700")}>{fmtMoney(qtyOf(i) * l.rate)}</div>
              </div>
              {dmode === "returns" && (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  {l.ppc > 1 && (
                    <label className="w-28">
                      <span className="label">Cartons returned</span>
                      <input className="input h-11 text-right text-base tabular-nums" inputMode="numeric" value={rets[i].ctn} placeholder="0" onChange={(e) => patchRet(i, { ctn: e.target.value.replace(/\D/g, "") })} />
                    </label>
                  )}
                  <label className="w-28">
                    <span className="label">{l.ppc > 1 ? "Loose pcs returned" : "Pieces returned"}</span>
                    <input className="input h-11 text-right text-base tabular-nums" inputMode="numeric" value={rets[i].pcs} placeholder="0" onChange={(e) => patchRet(i, { pcs: e.target.value.replace(/\D/g, "") })} />
                  </label>
                  <div className="pb-3 text-xs text-muted-foreground">= {fmtQty(Math.min(rawRet(i), l.planned), l.ppc)} returned</div>
                </div>
              )}
              {over === i && (
                <p className="mt-1 flex items-center gap-1 text-xs font-medium text-red-600">
                  <CircleAlertIcon className="size-3.5" /> More than was ordered
                </p>
              )}
              {short[i] && over !== i && (
                <label className="mt-2 block">
                  <span className="label">
                    {fmtQty(l.planned - qtyOf(i), l.ppc)} returned. Why? *
                  </span>
                  <select className={cn("input h-11", tried && !rows[i].reason && "border-red-400 bg-red-50")} value={rows[i].reason} onChange={(e) => patch(i, { reason: e.target.value })}>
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
      </Section>

      {anything && settled && (
        <p className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CircleCheckIcon className="mt-0.5 size-4 shrink-0" />
          <span>
            <b>Payment status: Paid.</b> This invoice is already fully paid, so there is nothing to collect.
          </span>
        </p>
      )}
      {anything && !settled && (
        <Section title="Payment status" subtitle={isInvoice ? "How much did the shop pay you? It is recorded against this invoice." : "How much did the shop pay you for this delivery?"}>
          <div className="space-y-3 p-3 sm:p-4">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment">
              {PAY.map(([v, title, desc]) => (
                <Choice key={v} compact selected={mode === v} onPick={() => setMode(v)} icon={PAY_ICON[v]} title={title} desc={desc} tone="blue" />
              ))}
            </div>
            {mode !== "credit" && (
              <div className="grid gap-3 sm:grid-cols-3">
                <label>
                  <span className="label">Amount received</span>
                  {mode === "full" ? (
                    <div className="input h-11 bg-muted text-base font-semibold tabular-nums">{fmtMoney(total)}</div>
                  ) : (
                    <input className="input h-11 text-base font-semibold tabular-nums" inputMode="decimal" placeholder="0" value={part} onChange={(e) => setPart(e.target.value.replace(/[^0-9.]/g, ""))} />
                  )}
                </label>
                <label>
                  <span className="label">Method</span>
                  <select className="input h-11" value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="cash">Cash</option>
                    <option value="bank">Bank transfer</option>
                    <option value="cheque">Cheque</option>
                  </select>
                </label>
                <label>
                  <span className="label">Reference (cheque / txn no.)</span>
                  <input className="input h-11" placeholder="Optional" value={reference} onChange={(e) => setReference(e.target.value)} />
                </label>
              </div>
            )}
            {mode === "part" && Number(part) > total && total > 0 && <p className="text-xs font-medium text-red-600">That is more than the bill ({fmtMoney(total)}). Choose “Paid in full” instead.</p>}
            <dl className="grid grid-cols-3 gap-2 rounded-lg bg-muted px-3 py-2.5 text-xs">
              <div>
                <dt className="text-muted-foreground">{isInvoice ? "Shop owes" : "Bill"}</dt>
                <dd className="text-sm font-semibold tabular-nums text-foreground">{fmtMoney(total)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Received</dt>
                <dd className="text-sm font-semibold tabular-nums text-emerald-700">{fmtMoney(paid)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Shop still owes</dt>
                <dd className="text-sm font-semibold tabular-nums text-amber-700">{fmtMoney(Math.max(0, total - paid))}</dd>
              </div>
            </dl>
          </div>
        </Section>
      )}

      {isInvoice && anything && planned - delivered > 0 && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="flex items-center gap-2 font-semibold">
            <PackageXIcon className="size-4" /> Returned goods: {fmtMoney(planned - delivered)}
          </div>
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
        <p className="flex items-start gap-2 rounded-xl border bg-muted px-4 py-3 text-sm text-muted-foreground">
          <InfoIcon className="mt-0.5 size-4 shrink-0" />
          Nothing is changed on the invoice. The office will be told and can send it out again.
        </p>
      )}

      <label className="block">
        <span className="label">Note for the office (optional)</span>
        <input className="input h-11" placeholder={anything ? "Anything the admin should know" : "Why was nothing delivered? *"} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />
          {error}
        </div>
      )}

      <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_12px_-6px_rgb(0_0_0/0.12)] backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="min-w-0 text-sm text-muted-foreground">
            {anything ? (
              <>
                <div className="text-xs">{isInvoice ? "Shop owes" : "Bill"}</div>
                <b className="text-lg leading-tight font-semibold tabular-nums text-foreground">{fmtMoney(total)}</b>
                {delivered < planned && <span className="ml-2 text-xs text-amber-700">{fmtMoney(planned - delivered)} short</span>}
              </>
            ) : (
              <span className="font-medium text-red-700">Nothing delivered</span>
            )}
          </div>
          <button type="button" className={cn("h-12 shrink-0 px-5 text-base", anything ? "btn-primary" : "btn-danger")} disabled={pending} onClick={submit}>
            {pending ? <Loader2Icon className="animate-spin" /> : anything ? <PackageCheckIcon /> : <PackageXIcon />}
            {pending ? "Saving…" : anything ? "Confirm delivery" : "Mark not delivered"}
          </button>
        </div>
      </div>
    </div>
  );
}
