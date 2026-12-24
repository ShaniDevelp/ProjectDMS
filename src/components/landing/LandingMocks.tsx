import { CheckIcon, MapPinIcon } from "lucide-react";
import type { ReactNode } from "react";

const MONO = "font-mono tabular-nums";

function Sheet({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`w-full max-w-[26rem] rounded-2xl bg-white p-5 text-ink shadow-[0_30px_80px_-20px_rgba(0,0,0,0.45)] ring-1 ring-black/5 ${className}`}>{children}</div>;
}

function Label({ children }: { children: ReactNode }) {
  return <div className="text-[11px] font-medium tracking-[0.08em] text-dim uppercase">{children}</div>;
}

/* ───────── Statement of account (hero + last step of the day) ───────── */

const LEDGER = [
  { date: "02 Dec", doc: "Opening balance", ref: "", dr: "", cr: "", bal: "12,000" },
  { date: "05 Dec", doc: "Sales invoice", ref: "INV-1038", dr: "36,200", cr: "", bal: "48,200" },
  { date: "09 Dec", doc: "Receipt", ref: "RCT-0212", dr: "", cr: "40,000", bal: "8,200" },
  { date: "14 Dec", doc: "Sales invoice", ref: "INV-1042", dr: "48,500", cr: "", bal: "56,700" },
  { date: "14 Dec", doc: "Cash at delivery", ref: "RCT-0231", dr: "", cr: "30,000", bal: "26,700" },
];

export function LedgerCard({ rows = LEDGER.length, className = "", hero = false }: { rows?: number; className?: string; hero?: boolean }) {
  const shown = LEDGER.slice(LEDGER.length - rows);
  return (
    <div {...(hero ? { "data-ledger": "" } : {})} className={`relative w-full rounded-2xl bg-white text-ink shadow-[0_40px_90px_-30px_rgba(40,25,120,0.35)] ring-1 ring-black/[0.06] ${className}`}>
      <div className="flex items-start justify-between gap-4 border-b border-rule px-5 pt-5 pb-4 sm:px-6">
        <div className="min-w-0">
          <Label>Statement of account</Label>
          <div className="mt-1.5 truncate text-[17px] font-semibold tracking-tight">Al-Shifa Pharmacy</div>
          <div className="mt-0.5 flex items-center gap-1 text-xs text-dim">
            <MapPinIcon className="size-3" aria-hidden /> Gulshan, Block 4 · December
          </div>
        </div>
        <div data-stamp className="shrink-0 -rotate-6 rounded-md border-2 border-iris px-2.5 py-1 text-[11px] font-bold tracking-[0.14em] text-iris uppercase">Balanced</div>
      </div>
      <div className={`grid grid-cols-[1fr_3.6rem_3.6rem_4.4rem] gap-x-2 px-5 py-2.5 text-[10px] font-medium tracking-[0.08em] text-dim uppercase sm:grid-cols-[3.5rem_1fr_5rem_5rem_5.5rem] sm:px-6`}>
        <span className="hidden sm:block">Date</span>
        <span>Document</span>
        <span className="text-right">Debit</span>
        <span className="text-right">Credit</span>
        <span className="text-right">Balance</span>
      </div>
      <div>
        {shown.map((r, i) => (
          <div
            key={r.ref || r.doc}
            data-row
            className={`grid grid-cols-[1fr_3.6rem_3.6rem_4.4rem] items-center gap-x-2 border-t border-rule px-5 py-3 text-[13px] sm:grid-cols-[3.5rem_1fr_5rem_5rem_5.5rem] sm:px-6 ${i === shown.length - 1 ? "bg-iris-soft/60" : ""}`}
          >
            <span className={`hidden text-xs text-dim sm:block ${MONO}`}>{r.date}</span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{r.doc}</span>
              {r.ref && <span className={`block text-[11px] text-dim ${MONO}`}>{r.ref}</span>}
            </span>
            <span className={`text-right ${MONO}`}>{r.dr}</span>
            <span className={`text-right text-iris ${MONO}`}>{r.cr}</span>
            <span className={`text-right font-semibold ${MONO}`}>{r.bal}</span>
          </div>
        ))}
      </div>
      <div data-row className="flex items-baseline justify-between border-t-2 border-ink px-5 py-4 sm:px-6">
        <span className="text-sm font-semibold">Closing balance</span>
        <span className="flex items-baseline gap-1.5">
          <span className="text-xs text-dim">Rs</span>
          <span data-balance="26700" className={`text-2xl font-semibold tracking-tight ${MONO}`}>26,700</span>
        </span>
      </div>
    </div>
  );
}

/* ───────── The day, step by step ───────── */

export function OrderVisual() {
  const rows = [
    ["Paracetamol 500mg", "6 ctn", "21,600"],
    ["Amoxicillin 500mg", "10 ctn 4 pcs", "18,400"],
    ["ORS sachets", "3 ctn", "8,500"],
  ];
  return (
    <Sheet>
      <Label>New order · taken by Bilal</Label>
      <div className="mt-1.5 text-[17px] font-semibold tracking-tight">Al-Shifa Pharmacy</div>
      <div className="mt-4 divide-y divide-rule border-y border-rule text-[13px]">
        {rows.map(([a, q, p]) => (
          <div key={a} className="flex items-center justify-between py-2.5">
            <span className="font-medium">{a}</span>
            <span className="flex gap-5 text-dim">
              <span>{q}</span>
              <span className={`w-14 text-right text-ink ${MONO}`}>{p}</span>
            </span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-baseline justify-between">
        <span className="text-sm text-dim">Total</span>
        <span className={`text-xl font-semibold ${MONO}`}>Rs 48,500</span>
      </div>
      <div className="mt-4 rounded-xl bg-ink py-2.5 text-center text-sm font-semibold text-white">Send order</div>
    </Sheet>
  );
}

export function CreditVisual() {
  return (
    <Sheet>
      <div className="flex items-baseline justify-between">
        <Label>Credit check</Label>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
          <CheckIcon className="size-3" aria-hidden /> Cleared
        </span>
      </div>
      <div className="mt-1.5 text-[17px] font-semibold tracking-tight">Al-Shifa Pharmacy</div>
      <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-rule">
        <div className="bg-ink" style={{ width: "8.2%" }} />
        <div className="bg-iris" style={{ width: "48.5%" }} />
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-dim">
        <span>0</span>
        <span>Limit 100,000</span>
      </div>
      <dl className="mt-5 divide-y divide-rule border-y border-rule text-[13px]">
        {[
          ["Already owed", "8,200", "bg-ink"],
          ["This order", "48,500", "bg-iris"],
          ["Overdue bills", "None", ""],
        ].map(([k, v, c]) => (
          <div key={k} className="flex items-center justify-between py-2.5">
            <dt className="flex items-center gap-2 font-medium">
              {c && <span className={`size-2 rounded-full ${c}`} />}
              {k}
            </dt>
            <dd className={MONO}>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex justify-between text-sm">
        <span className="text-dim">Room left</span>
        <span className={`font-semibold ${MONO}`}>Rs 43,300</span>
      </div>
    </Sheet>
  );
}

export function StockVisual() {
  const rows = [
    ["Paracetamol 500mg", "B-2291", "Mar 2027", "6 ctn", true],
    ["Paracetamol 500mg", "B-2304", "Aug 2027", "", false],
    ["ORS sachets", "B-1177", "Feb 2027", "3 ctn", true],
  ] as const;
  return (
    <Sheet>
      <div className="flex items-baseline justify-between">
        <Label>Invoice INV-1042 · stock out</Label>
      </div>
      <div className="mt-4 divide-y divide-rule border-y border-rule text-[13px]">
        {rows.map(([item, batch, exp, qty, picked]) => (
          <div key={batch} className={`grid grid-cols-[1fr_auto_auto] items-center gap-x-4 py-2.5 ${picked ? "" : "text-dim"}`}>
            <span className="min-w-0">
              <span className="block truncate font-medium text-inherit">{item}</span>
              <span className={`block text-[11px] ${MONO}`}>{batch}</span>
            </span>
            <span className="text-xs">Exp {exp}</span>
            <span className="w-14 text-right">
              {picked ? <span className="rounded-md bg-iris-soft px-1.5 py-0.5 text-xs font-semibold text-iris">{qty}</span> : <span className="text-xs">held</span>}
            </span>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

export function DeliveryVisual() {
  return (
    <Sheet>
      <div className="flex items-baseline justify-between">
        <Label>Stop 2 of 3 · Asif</Label>
        <span className="rounded-full bg-iris-soft px-2 py-0.5 text-[11px] font-semibold text-iris">In progress</span>
      </div>
      <div className="mt-1.5 text-[17px] font-semibold tracking-tight">Al-Shifa Pharmacy</div>
      <dl className="mt-4 divide-y divide-rule border-y border-rule text-[13px]">
        {[
          ["Delivered", "23 of 24 ctn"],
          ["Returned", "1 ctn · damaged in transit"],
          ["Invoice", "Rs 48,500"],
        ].map(([k, v]) => (
          <div key={k} className="flex items-center justify-between py-2.5">
            <dt className="font-medium">{k}</dt>
            <dd className="text-dim">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 rounded-xl border border-rule px-3.5 py-3">
        <Label>Cash received</Label>
        <div className={`mt-0.5 text-xl font-semibold ${MONO}`}>Rs 30,000</div>
      </div>
      <div className="mt-4 rounded-xl bg-ink py-2.5 text-center text-sm font-semibold text-white">Confirm delivery</div>
    </Sheet>
  );
}

export function KhataVisual() {
  return <LedgerCard rows={3} className="max-w-[33rem]" />;
}

/* ───────── Roles ───────── */

export function OwnerMock() {
  const bars = [34, 48, 41, 63, 55, 82, 70];
  return (
    <div className="w-full rounded-2xl bg-ink-2 p-5 text-white ring-1 ring-white/10">
      <div className="flex items-center justify-between text-xs text-white/50">
        <span className="font-medium text-white">Dashboard</span>
        <span>This month</span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        {[
          ["Sales", "2.14M"],
          ["Receivable", "1.20M"],
          ["Cash in", "0.86M"],
        ].map(([k, v]) => (
          <div key={k}>
            <div className="text-[11px] text-white/50">{k}</div>
            <div className={`mt-0.5 text-lg font-semibold ${MONO}`}>{v}</div>
          </div>
        ))}
      </div>
      <div className="mt-5 flex h-28 items-end gap-2">
        {bars.map((h, i) => (
          <div key={i} className={`flex-1 rounded-t ${i === bars.length - 2 ? "bg-iris" : "bg-white/15"}`} style={{ height: `${h}%` }} />
        ))}
      </div>
      <div className="mt-4 space-y-px overflow-hidden rounded-xl bg-white/10 text-xs">
        {[
          ["Al-Shifa Pharmacy", "Order held · over limit"],
          ["Cough syrup B-0931", "Expires in 58 days"],
        ].map(([a, b]) => (
          <div key={a} className="flex items-center justify-between bg-ink-2 px-3 py-2.5">
            <span className="font-medium">{a}</span>
            <span className="text-white/50">{b}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Phone({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[17rem] rounded-2xl bg-white p-4 text-ink shadow-xl shadow-ink/10 ring-1 ring-black/5">{children}</div>
  );
}

export function RepMock() {
  return (
    <Phone>
      <div className="flex items-center gap-1 text-[10px] text-dim">
        <MapPinIcon className="size-3" aria-hidden /> Gulshan, Block 4
      </div>
      <div className="mt-0.5 text-[13px] font-semibold">Al-Shifa Pharmacy</div>
      <div className="mt-3 divide-y divide-rule border-y border-rule text-[11px]">
        {[
          ["Paracetamol 500mg", "6 ctn"],
          ["Amoxicillin 500mg", "10 ctn 4 pcs"],
          ["ORS sachets", "3 ctn"],
        ].map(([a, b]) => (
          <div key={a} className="flex justify-between py-2">
            <span className="font-medium">{a}</span>
            <span className="text-dim">{b}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-lg bg-ink py-2 text-center text-[11px] font-semibold text-white">Send order</div>
    </Phone>
  );
}

export function RiderMock() {
  return (
    <Phone>
      <div className="text-[10px] text-dim">Route · 3 stops</div>
      <div className="mt-2 space-y-1.5 text-[11px]">
        {[
          ["Noor Medical Store", "Delivered", true],
          ["Al-Shifa Pharmacy", "Collect 30,000", false],
          ["Bismillah Pharmacy", "Next", false],
        ].map(([a, b, done]) => (
          <div key={a as string} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 ${done ? "bg-emerald-50" : "bg-paper"}`}>
            <span className={`grid size-4 shrink-0 place-items-center rounded-full ${done ? "bg-emerald-500 text-white" : "border border-dim/40"}`}>{done && <CheckIcon className="size-2.5" aria-hidden />}</span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{a as string}</span>
              <span className="block truncate text-[10px] text-dim">{b as string}</span>
            </span>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-lg bg-ink py-2 text-center text-[11px] font-semibold text-white">Confirm delivery</div>
    </Phone>
  );
}
