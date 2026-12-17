import { BayyanMark } from "@/components/BayyanLogo";
import { calcLine, fmtValue, type ChargeSnap, type CustomValues, type DocField } from "@/lib/doc-fields";
import type { BusinessProfile } from "@/server/business";

type Line = {
  item: string;
  batchNo: string | null;
  /** "Mar-28" (several batches: comma separated). */
  expiry: string | null;
  ppc: number;
  /** Paid pieces. */
  qty: number;
  /** Trade price per piece. */
  tp: number;
  /** Free pieces. */
  bonus: number;
  discPct: number;
  taxPct: number;
  awhPct: number;
  /** Net amount as saved on the invoice. */
  amount: number;
  custom: CustomValues;
  charges: ChargeSnap[];
};

/** A paper column (from the business's print layout). */
export type PrintCol = { key: string; label: string; field: DocField | null };

export type InvoicePrintData = {
  business: BusinessProfile;
  no: string;
  date: string;
  dueDate: string | null;
  status: string; // draft | submitted | cancelled
  paymentLabel: string; // Pending / Paid / Partly Paid / Overdue
  customer: {
    name: string;
    owner: string | null;
    phone: string | null;
    address: string | null;
    licenseNo: string | null;
    cnic: string | null;
    region: string | null;
  };
  /** Booking man (the salesperson). */
  salesperson: string | null;
  deliveryMan: string | null;
  /** Who made the invoice. */
  madeBy: string | null;
  orderNo: string | null;
  orderDate: string | null;
  lines: Line[];
  total: number;
  paid: number;
  due: number;
  /** What the shop owed before this invoice. */
  prevBalance: number;
  remarks: string | null;
  columns: PrintCol[];
  /** Document-level custom fields (information). */
  headFields: { label: string; value: string }[];
  /** Document-level discounts / taxes / charges. */
  headCharges: ChargeSnap[];
  /** Sum of the lines (before document-level charges). */
  subtotal: number;
};

/** The paper sheet always shows at least this many rows, like a printed invoice pad. */
const MIN_ROWS = 14;

/** 2026-12-07 → 07-12-26 */
const dmy = (iso: string | null) => {
  if (!iso) return "";
  const [y, mo, d] = iso.slice(0, 10).split("-");
  return d && mo && y ? `${d}-${mo}-${y.slice(2)}` : iso;
};
/** 950 → "950", 12.5 → "12.50": whole rupees print without decimals, like the paper invoices. */
const amt = (v: number) => (Math.abs(v - Math.round(v)) < 0.005 ? Math.round(v).toLocaleString("en-PK") : v.toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const blankIfZero = (v: number) => (v ? amt(v) : "");

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="grid grid-cols-[6.8rem_1fr] gap-x-2">
      <dt className="font-semibold">{label}</dt>
      <dd className="min-w-0 break-words">{value ?? ""}</dd>
    </div>
  );
}

/**
 * The paper invoice, laid out like a distributor's printed sale invoice: business header, a grey "Sale Invoice"
 * band, three columns of invoice / order / customer details, then the 13-column item grid (Sr.NO … Net Amount)
 * padded to a full pad of rows, the total, signatures and a small "Powered by Bayyan" mark.
 * Only shown when printing (or on the print preview).
 */
export function InvoicePrint({ d, preview = false }: { d: InvoicePrintData; /** Also show the sheet on screen (the print page), not only when printing. */ preview?: boolean }) {
  const stamp = d.status === "cancelled" ? "CANCELLED" : d.status === "draft" ? "DRAFT" : null;
  const b = d.business;
  const fields = d.columns.map((c) => c.field).filter((x): x is DocField => !!x);
  const rows = d.lines.map((l) => ({
    l,
    p: calcLine({ qty: l.qty, rate: l.tp, discPct: l.discPct, taxPct: l.taxPct, awhPct: l.awhPct, bonus: l.bonus, sales: true }, fields, l.custom, { fixed: l.charges }),
  }));
  type Row = (typeof rows)[number];
  const cell = (c: PrintCol, { l, p }: Row, i: number): [string, string] => {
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
      case "quantity": return [String(l.qty), "text-center"];
      case "rate": return [blankIfZero(l.tp), "text-right"];
      case "bonus": return [l.bonus ? String(l.bonus) : "", "text-center"];
      case "net_rate": return [amt(p.netRate), "text-right"];
      case "qty": return [String(l.qty + l.bonus), "text-center"];
      case "disc": return [l.discPct ? String(l.discPct) : "", "text-center"];
      case "tax": return [blankIfZero(p.tax), "text-right"];
      case "awh": return [blankIfZero(p.awh), "text-right"];
      case "amount": return [amt(l.amount), "text-right font-semibold"];
      default: return ["", ""];
    }
  };
  const sumCol = (c: PrintCol): string => {
    if (c.field) {
      const money = c.field.role !== "info" || c.field.type === "money";
      return money ? blankIfZero(rows.reduce((t, r) => t + (r.l.charges.find((x) => x.id === c.field!.id)?.amount ?? (c.field!.type === "money" ? Number(r.l.custom[String(c.field!.id)]) || 0 : 0)), 0)) : "";
    }
    switch (c.key) {
      case "item": return "Total";
      case "quantity": return String(rows.reduce((t, r) => t + r.l.qty, 0));
      case "bonus": return String(rows.reduce((t, r) => t + r.l.bonus, 0) || "");
      case "qty": return String(rows.reduce((t, r) => t + r.l.qty + r.l.bonus, 0));
      case "tax": return blankIfZero(rows.reduce((t, r) => t + r.p.tax, 0));
      case "awh": return blankIfZero(rows.reduce((t, r) => t + r.p.awh, 0));
      case "amount": return amt(d.subtotal);
      default: return "";
    }
  };
  const pad = Math.max(0, MIN_ROWS - rows.length);
  const now = new Date();
  const genDate = `${String(now.getDate()).padStart(2, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getFullYear()).slice(2)}`;
  const th = "border border-slate-500 px-1 py-1 font-semibold leading-tight";
  const td = "border-x border-slate-400 px-1 py-[3px] tabular-nums";

  return (
    <div
      className={`invoice-sheet relative bg-white text-[10.5px] leading-snug text-slate-900 print:flex print:flex-col ${preview ? "mx-auto flex w-[210mm] max-w-full flex-col rounded-md border p-6 shadow-md print:w-auto print:rounded-none print:border-0 print:p-0 print:shadow-none" : "hidden"}`}
    >
      {stamp && (
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-12 text-8xl font-black tracking-widest text-slate-200">{stamp}</span>
        </div>
      )}

      {/* Business header */}
      <div className="text-center">
        <div className="text-xl font-bold uppercase tracking-wide">{b.name}</div>
        {b.address && <div className="font-semibold">{b.address}</div>}
        {b.phone && <div className="font-semibold">Phone# {b.phone}</div>}
        {b.licenseNo && <div className="font-semibold">Licence No: {b.licenseNo}</div>}
        {b.ntn && <div className="font-semibold">NTN No: {b.ntn}</div>}
      </div>

      {/* Title band */}
      <div className="mt-2 bg-slate-300 py-1 text-center text-base font-semibold tracking-wide [print-color-adjust:exact]">Sale Invoice</div>

      {/* Invoice / order / customer details */}
      <dl className="mt-3 grid grid-cols-3 gap-x-4 gap-y-0.5">
        <div className="space-y-0.5">
          <Field label="Invoice No" value={d.no} />
          <Field label="SaleOrder No" value={d.orderNo} />
          <Field label="DSS ID" />
          <Field label="Order From" value={d.orderNo ? "Sales order" : "Counter"} />
          <Field label="Booking Man" value={d.salesperson} />
          <Field label="Ship To" />
          <Field label="Remarks" value={d.remarks} />
        </div>
        <div className="space-y-0.5">
          <Field label="Invoice Date" value={dmy(d.date)} />
          <Field label="Sale Order Type" value="Regular" />
          <Field label="Due Date" value={dmy(d.dueDate)} />
          <Field label="Reference Date" value={dmy(d.orderDate)} />
          <Field label="Delivery Man" value={d.deliveryMan} />
          <Field label="User" value={d.madeBy} />
          <Field label="Gen.Date" value={genDate} />
        </div>
        <div className="space-y-0.5">
          <Field label="Customer" value={d.customer.name} />
          <Field label="License No" value={d.customer.licenseNo} />
          <Field label="Phone No" value={d.customer.phone} />
          <Field label="CNIC No" value={d.customer.cnic} />
          <Field label="Address" value={d.customer.address} />
          <Field label="Region" value={d.customer.region} />
          <Field label="Owner" value={d.customer.owner} />
        </div>
      </dl>

      {d.headFields.length > 0 && (
        <dl className="mt-1 grid grid-cols-3 gap-x-4 gap-y-0.5">
          {d.headFields.map((h) => (
            <Field key={h.label} label={h.label} value={h.value} />
          ))}
        </dl>
      )}

      {/* Items: the business's paper columns */}
      <table className="mt-3 w-full border-collapse border border-slate-500 text-[10px]">
        <thead className="bg-slate-100 [print-color-adjust:exact]">
          <tr>
            {d.columns.map((c) => (
              <th key={c.key} className={`${th} ${c.key === "sr" ? "w-7" : ""} ${c.key === "item" ? "text-left" : ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-slate-300 [break-inside:avoid]">
              {d.columns.map((c) => {
                const [v, cls] = cell(c, r, i);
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
              {d.columns.map((c, j) => (
                <td key={j} className={`${td} ${c.key === "sr" ? "text-center text-slate-500" : ""}`}>
                  {c.key === "sr" ? rows.length + i + 1 : ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-slate-600 bg-slate-100 font-bold [print-color-adjust:exact]">
            {d.columns.map((c) => (
              <td key={c.key} className={`px-1 py-1 tabular-nums ${c.key === "item" ? "text-right" : c.key === "amount" ? "text-right text-[11px]" : "text-center"}`}>
                {sumCol(c)}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>

      {/* Totals, like the paper invoice */}
      <div className="mt-2 flex justify-between gap-8 [break-inside:avoid]">
        <dl className="space-y-0.5 font-semibold">
          <div className="grid grid-cols-[7rem_auto] gap-x-2">
            <dt>This Page Total</dt>
            <dd className="tabular-nums">{amt(d.total)}</dd>
          </div>
          <div className="grid grid-cols-[7rem_auto] gap-x-2">
            <dt>Received</dt>
            <dd className="tabular-nums">{d.paid ? amt(d.paid) : ""}</dd>
          </div>
        </dl>
        <dl className="w-64 space-y-0.5">
          {d.headCharges.length > 0 && (
            <>
              <div className="flex justify-between">
                <dt>Items Total</dt>
                <dd className="tabular-nums">{amt(d.subtotal)}</dd>
              </div>
              {d.headCharges.map((c) => (
                <div key={c.id} className="flex justify-between">
                  <dt>
                    {c.label}
                    {c.pct !== null ? ` (${c.pct}%)` : ""}
                  </dt>
                  <dd className="tabular-nums">
                    {c.role === "discount" ? "−" : ""}
                    {amt(c.amount)}
                  </dd>
                </div>
              ))}
            </>
          )}
          <div className="flex justify-between font-semibold">
            <dt>Gross Amount:</dt>
            <dd className="tabular-nums">{amt(d.total)}</dd>
          </div>
          <div className="flex justify-between font-semibold">
            <dt>Previous Balance</dt>
            <dd className="tabular-nums">{d.prevBalance ? amt(d.prevBalance) : ""}</dd>
          </div>
          <div className="flex justify-between border-t border-slate-600 pt-0.5 text-[12px] font-bold">
            <dt>Total Balance</dt>
            <dd className="tabular-nums">{amt(d.prevBalance + d.total)}</dd>
          </div>
        </dl>
      </div>

      {/* Footer text (warranty / notes), set under "Edit header & footer" */}
      {b.invoiceFooter && (
        <div className="mt-4 space-y-0.5 text-[9.5px] leading-snug [break-inside:avoid]">
          {b.invoiceFooter.split(/\r?\n/).map((line, i) =>
            line.trim() ? (
              <p key={i} className={line.trim().endsWith(":") ? "font-bold underline" : ""}>
                {line}
              </p>
            ) : (
              <div key={i} className="h-1.5" />
            ),
          )}
        </div>
      )}

      {/* Signature & stamp */}
      <div className="mt-10 grid grid-cols-2 gap-16 [break-inside:avoid]">
        <div className="border-t border-slate-400 pt-1 text-center text-slate-500">Received by (name &amp; signature)</div>
        <div className="border-t border-slate-400 pt-1 text-center text-slate-500">For {b.name} (signature &amp; stamp)</div>
      </div>

      {/* Footer (pinned to the bottom of the page) */}
      <div className="h-8" />
      <div className="mt-auto flex items-center justify-between border-t border-slate-200 pt-2 text-[9px] text-slate-500 [break-inside:avoid]">
        <span>Goods once sold will be taken back only as per company policy.</span>
        <span className="flex items-center gap-1.5">
          Powered by
          <BayyanMark size={14} />
          <b className="text-slate-700">Bayyan</b>
        </span>
      </div>
    </div>
  );
}
