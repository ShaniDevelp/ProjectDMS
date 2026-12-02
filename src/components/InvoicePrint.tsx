import { fmtMoney, fmtQty } from "@/lib/docs-meta";

type Line = { item: string; code: string; ppc: number; qty: number; rate: number; amount: number };

export type InvoicePrintData = {
  business: string;
  no: string;
  date: string;
  dueDate: string | null;
  status: string; // draft | submitted | cancelled
  paymentLabel: string; // Pending / Paid / Partly Paid / Overdue
  customer: { name: string; owner: string | null; phone: string | null; address: string | null };
  salesperson: string | null;
  orderNo: string | null;
  lines: Line[];
  total: number;
  paid: number;
  due: number;
  remarks: string | null;
};

/** The platform mark (not a link): a rounded square with a "D". */
function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#0284c7" />
      <path d="M11 8h5.5a8 8 0 010 16H11V8zm4.2 3.8v8.4h1.3a4.2 4.2 0 000-8.4h-1.3z" fill="#fff" fillRule="evenodd" />
    </svg>
  );
}

/**
 * The paper invoice. Only shown when printing (the screen keeps its normal page). No links, no buttons, no menus:
 * business name on top, who it is for, the items, the money, signatures, and a small "Powered by DMS" mark.
 */
export function InvoicePrint({ d, preview = false }: { d: InvoicePrintData; /** Also show the sheet on screen (the print page), not only when printing. */ preview?: boolean }) {
  const stamp = d.status === "cancelled" ? "CANCELLED" : d.status === "draft" ? "DRAFT" : null;
  return (
    <div className={`invoice-sheet relative bg-white text-[12px] leading-relaxed text-slate-900 print:flex print:flex-col ${preview ? "mx-auto flex w-[210mm] max-w-full flex-col rounded-md border shadow-md print:w-auto print:rounded-none print:border-0 print:shadow-none" : "hidden"}`}>
      {stamp && (
        <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-12 text-8xl font-black tracking-widest text-slate-200">{stamp}</span>
        </div>
      )}

      {/* Header: business on the left, invoice identity on the right */}
      <div className="flex items-start justify-between gap-6 border-b-2 border-slate-800 pb-4">
        <div>
          <div className="text-2xl font-bold tracking-tight">{d.business}</div>
        </div>
        <div className="text-right">
          <div className="text-xl font-bold uppercase tracking-wide text-slate-800">Invoice</div>
          <div className="mt-1 text-sm font-semibold">{d.no}</div>
        </div>
      </div>

      {/* Bill to + invoice facts */}
      <div className="mt-5 grid grid-cols-2 gap-8">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">Billed to</div>
          <div className="mt-1 text-sm font-semibold">{d.customer.name}</div>
          {d.customer.owner && <div className="text-slate-600">{d.customer.owner}</div>}
          {d.customer.address && <div className="text-slate-600">{d.customer.address}</div>}
          {d.customer.phone && <div className="text-slate-600">{d.customer.phone}</div>}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 justify-self-end text-right">
          <dt className="text-slate-500">Date</dt>
          <dd className="font-medium">{d.date}</dd>
          {d.dueDate && (
            <>
              <dt className="text-slate-500">Due date</dt>
              <dd className="font-medium">{d.dueDate}</dd>
            </>
          )}
          {d.orderNo && (
            <>
              <dt className="text-slate-500">Order</dt>
              <dd className="font-medium">{d.orderNo}</dd>
            </>
          )}
          {d.salesperson && (
            <>
              <dt className="text-slate-500">Salesperson</dt>
              <dd className="font-medium">{d.salesperson}</dd>
            </>
          )}
          <dt className="text-slate-500">Payment</dt>
          <dd className="font-semibold">{d.paymentLabel}</dd>
        </dl>
      </div>

      {/* Items */}
      <table className="mt-6 w-full border-collapse text-[12px]">
        <thead>
          <tr className="border-y border-slate-800 bg-slate-100 text-[10px] uppercase tracking-wider text-slate-600">
            <th className="w-8 px-2 py-2 text-left font-semibold">#</th>
            <th className="px-2 py-2 text-left font-semibold">Item</th>
            <th className="px-2 py-2 text-right font-semibold">Quantity</th>
            <th className="px-2 py-2 text-right font-semibold">Rate / pc</th>
            <th className="px-2 py-2 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => (
            <tr key={i} className="border-b border-slate-200 [break-inside:avoid]">
              <td className="px-2 py-2 align-top text-slate-500">{i + 1}</td>
              <td className="px-2 py-2 align-top">
                <div className="font-medium">{l.item}</div>
                <div className="text-[10px] text-slate-500">{l.code}</div>
              </td>
              <td className="whitespace-nowrap px-2 py-2 text-right align-top tabular-nums">{fmtQty(l.qty, l.ppc)}</td>
              <td className="whitespace-nowrap px-2 py-2 text-right align-top tabular-nums">{fmtMoney(l.rate)}</td>
              <td className="whitespace-nowrap px-2 py-2 text-right align-top font-medium tabular-nums">{fmtMoney(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <div className="mt-4 flex justify-end [break-inside:avoid]">
        <dl className="w-64 space-y-1">
          <div className="flex justify-between border-t border-slate-800 pt-2 text-sm font-bold">
            <dt>Total</dt>
            <dd className="tabular-nums">{fmtMoney(d.total)}</dd>
          </div>
          <div className="flex justify-between text-slate-600">
            <dt>Received</dt>
            <dd className="tabular-nums">{fmtMoney(d.paid)}</dd>
          </div>
          <div className="flex justify-between rounded bg-slate-100 px-2 py-1.5 text-sm font-bold">
            <dt>Balance due</dt>
            <dd className="tabular-nums">{fmtMoney(d.due)}</dd>
          </div>
        </dl>
      </div>

      {d.remarks && (
        <div className="mt-5 text-slate-600 [break-inside:avoid]">
          <span className="font-semibold text-slate-800">Note: </span>
          {d.remarks}
        </div>
      )}

      {/* Signatures */}
      <div className="mt-14 grid grid-cols-2 gap-16 [break-inside:avoid]">
        <div className="border-t border-slate-400 pt-1 text-center text-[11px] text-slate-500">Delivered by</div>
        <div className="border-t border-slate-400 pt-1 text-center text-[11px] text-slate-500">Received by (name &amp; signature)</div>
      </div>

      {/* Footer (pinned to the bottom of the page) */}
      <div className="h-10" />
      <div className="mt-auto flex items-center justify-between border-t border-slate-200 pt-3 text-[10px] text-slate-500 [break-inside:avoid]">
        <span>Thank you for your business.</span>
        <span className="flex items-center gap-1.5">
          Powered by
          <Logo size={16} />
          <b className="text-slate-700">DMS</b>
        </span>
      </div>
    </div>
  );
}
