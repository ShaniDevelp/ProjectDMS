import { BayyanMark } from "@/components/BayyanLogo";
import { fmtValue, type ChargeSnap, type CustomValues } from "@/lib/doc-fields";
import type { BusinessProfile } from "@/server/business";
import type { PrintCol } from "./InvoicePrint";

type Line = {
  item: string;
  batchNo: string | null;
  /** "31-03-28" */
  expiry: string | null;
  ppc: number;
  /** Paid pieces received. */
  qty: number;
  /** Free pieces (supplier scheme). */
  free: number;
  rejected: number;
  rate: number;
  /** Supplier's discount %. */
  disc: number;
  amount: number;
  custom: CustomValues;
  charges: ChargeSnap[];
};

export type GrnPrintData = {
  business: BusinessProfile;
  no: string;
  date: string;
  status: string; // draft | submitted | cancelled
  supplier: { name: string; phone: string | null; address: string | null };
  warehouse: string | null;
  poNo: string | null;
  poDate: string | null;
  /** Supplier's delivery challan no. */
  supplierRef: string | null;
  remarks: string | null;
  lines: Line[];
  columns: PrintCol[];
  headFields: { label: string; value: string }[];
  headCharges: ChargeSnap[];
  subtotal: number;
  total: number;
};

const MIN_ROWS = 12;

/** 2026-12-07 → 07-12-26 */
const dmy = (iso: string | null) => {
  if (!iso) return "";
  const [y, mo, d] = iso.slice(0, 10).split("-");
  return d && mo && y ? `${d}-${mo}-${y.slice(2)}` : iso;
};
const amt = (v: number) => (Math.abs(v - Math.round(v)) < 0.005 ? Math.round(v).toLocaleString("en-PK") : v.toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
/** 25 pcs at 10/ctn → "2 ctn + 5" */
const qtyText = (n: number, ppc: number) => {
  if (!n) return "";
  if (ppc <= 1) return String(n);
  const c = Math.floor(n / ppc);
  const p = n % ppc;
  return c && p ? `${c} ctn + ${p}` : c ? `${c} ctn` : String(p);
};

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="grid grid-cols-[6.8rem_1fr] gap-x-2">
      <dt className="font-semibold">{label}</dt>
      <dd className="min-w-0 break-words">{value ?? ""}</dd>
    </div>
  );
}

/** The paper Purchase Receipt (goods receipt). Only shown when printing. */
export function GrnPrint({ d }: { d: GrnPrintData }) {
  const stamp = d.status === "cancelled" ? "CANCELLED" : d.status === "draft" ? "DRAFT" : null;
  const b = d.business;
  const pad = Math.max(0, MIN_ROWS - d.lines.length);
  const hasFree = d.lines.some((l) => l.free > 0);
  const hasRejected = d.lines.some((l) => l.rejected > 0);
  const hasDisc = d.lines.some((l) => l.disc > 0);
  // Free / Rejected / Disc only print when used.
  const columns = d.columns.filter((c) => (c.key !== "free" || hasFree) && (c.key !== "rejected" || hasRejected) && (c.key !== "disc" || hasDisc));
  const cell = (c: PrintCol, l: Line, i: number): [string, string] => {
    if (c.field) {
      const v = l.custom[String(c.field.id)];
      const ch = l.charges.find((x) => x.id === c.field!.id);
      return [v !== undefined && v !== null && v !== "" ? fmtValue(c.field, v) : ch ? amt(ch.amount) : "", c.field.type === "text" ? "text-left" : "text-right"];
    }
    switch (c.key) {
      case "sr": return [String(i + 1), "text-center"];
      case "item": return [l.item, "text-left"];
      case "batch": return [l.batchNo ?? "", "text-center"];
      case "expiry": return [l.expiry ?? "", "text-center"];
      case "received": return [qtyText(l.qty, l.ppc), "text-center"];
      case "free": return [qtyText(l.free, l.ppc), "text-center"];
      case "rejected": return [qtyText(l.rejected, l.ppc), "text-center"];
      case "rate": return [amt(l.rate), "text-right"];
      case "disc": return [l.disc ? `${l.disc}%` : "", "text-center"];
      case "amount": return [amt(l.amount), "text-right font-semibold"];
      default: return ["", ""];
    }
  };
  const total = (c: PrintCol): string => {
    if (c.field) return c.field.role !== "info" ? amt(d.lines.reduce((t, l) => t + (l.charges.find((x) => x.id === c.field!.id)?.amount ?? 0), 0)) : "";
    switch (c.key) {
      case "item": return "Total";
      case "received": return `${sum((l) => l.qty)} pcs`;
      case "free": return `${sum((l) => l.free)} pcs`;
      case "rejected": return `${sum((l) => l.rejected)} pcs`;
      case "amount": return amt(d.subtotal);
      default: return "";
    }
  };
  const th = "border border-slate-500 px-1 py-1 font-semibold leading-tight";
  const td = "border-x border-slate-400 px-1 py-[3px] tabular-nums";
  const sum = (f: (l: Line) => number) => d.lines.reduce((t, l) => t + f(l), 0);

  return (
    <div className="invoice-sheet relative hidden bg-white text-[10.5px] leading-snug text-slate-900 print:flex print:flex-col">
      {stamp && (
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-12 text-8xl font-black tracking-widest text-slate-200">{stamp}</span>
        </div>
      )}

      <div className="text-center">
        <div className="text-xl font-bold uppercase tracking-wide">{b.name}</div>
        {b.address && <div className="font-semibold">{b.address}</div>}
        {b.phone && <div className="font-semibold">Phone# {b.phone}</div>}
        {b.licenseNo && <div className="font-semibold">Licence No: {b.licenseNo}</div>}
        {b.ntn && <div className="font-semibold">NTN No: {b.ntn}</div>}
      </div>

      <div className="mt-2 bg-slate-300 py-1 text-center text-base font-semibold tracking-wide [print-color-adjust:exact]">Purchase Receipt</div>

      <dl className="mt-3 grid grid-cols-3 gap-x-4 gap-y-0.5">
        <div className="space-y-0.5">
          <Field label="Receipt No" value={d.no} />
          <Field label="Receipt Date" value={dmy(d.date)} />
          <Field label="Warehouse" value={d.warehouse} />
        </div>
        <div className="space-y-0.5">
          <Field label="Purchase Order" value={d.poNo} />
          <Field label="PO Date" value={dmy(d.poDate)} />
          <Field label="Challan No" value={d.supplierRef} />
        </div>
        <div className="space-y-0.5">
          <Field label="Supplier" value={d.supplier.name} />
          <Field label="Phone No" value={d.supplier.phone} />
          <Field label="Address" value={d.supplier.address} />
        </div>
      </dl>
      {d.remarks && (
        <dl className="mt-1">
          <Field label="Remarks" value={d.remarks} />
        </dl>
      )}

      {d.headFields.length > 0 && (
        <dl className="mt-1 grid grid-cols-3 gap-x-4 gap-y-0.5">
          {d.headFields.map((h) => (
            <Field key={h.label} label={h.label} value={h.value} />
          ))}
        </dl>
      )}

      <table className="mt-3 w-full border-collapse border border-slate-500 text-[10px]">
        <thead className="bg-slate-100 [print-color-adjust:exact]">
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={`${th} ${c.key === "sr" ? "w-7" : ""} ${c.key === "item" ? "text-left" : ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => (
            <tr key={i} className="border-b border-slate-300 [break-inside:avoid]">
              {columns.map((c) => {
                const [v, cls] = cell(c, l, i);
                return (
                  <td key={c.key} className={`${td} ${cls}`}>
                    {v}
                  </td>
                );
              })}
            </tr>
          ))}
          {Array.from({ length: pad }, (_, i) => (
            <tr key={`pad${i}`} className="h-[17px] border-b border-slate-300">
              {columns.map((c, j) => (
                <td key={j} className={`${td} ${c.key === "sr" ? "text-center text-slate-500" : ""}`}>
                  {c.key === "sr" ? d.lines.length + i + 1 : ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-slate-600 bg-slate-100 font-bold [print-color-adjust:exact]">
            {columns.map((c) => (
              <td key={c.key} className={`px-1 py-1 tabular-nums ${c.key === "item" ? "text-right" : c.key === "amount" ? "text-right text-[11px]" : "text-center"}`}>
                {total(c)}
              </td>
            ))}
          </tr>
          {d.headCharges.map((c) => (
            <tr key={c.id}>
              <td colSpan={columns.length - 1} className="px-1 py-0.5 text-right">
                {c.label}
                {c.pct !== null ? ` (${c.pct}%)` : ""}
              </td>
              <td className="px-1 py-0.5 text-right tabular-nums">
                {c.role === "discount" ? "−" : ""}
                {amt(c.amount)}
              </td>
            </tr>
          ))}
          {d.headCharges.length > 0 && (
            <tr className="font-bold">
              <td colSpan={columns.length - 1} className="px-1 py-1 text-right">
                Grand Total
              </td>
              <td className="px-1 py-1 text-right text-[11px] tabular-nums">{amt(d.total)}</td>
            </tr>
          )}
        </tfoot>
      </table>

      <div className="mt-12 grid grid-cols-3 gap-10 [break-inside:avoid]">
        <div className="border-t border-slate-400 pt-1 text-center text-slate-500">Delivered by (supplier)</div>
        <div className="border-t border-slate-400 pt-1 text-center text-slate-500">Received by (store)</div>
        <div className="border-t border-slate-400 pt-1 text-center text-slate-500">For {b.name} (signature &amp; stamp)</div>
      </div>

      <div className="h-8" />
      <div className="mt-auto flex items-center justify-end border-t border-slate-200 pt-2 text-[9px] text-slate-500 [break-inside:avoid]">
        <span className="flex items-center gap-1.5">
          Powered by
          <BayyanMark size={14} />
          <b className="text-slate-700">Bayyan</b>
        </span>
      </div>
    </div>
  );
}
