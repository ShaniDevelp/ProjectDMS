import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RepNotLinked } from "@/components/RepNotLinked";
import { Badge, Card, PageHeader } from "@/components/ui";
import { fmtMoney, fmtQty } from "@/lib/docs-meta";
import { requireRep } from "@/server/auth/dal";
import { repOrder } from "@/server/rep";

export const metadata: Metadata = { title: "Order · DMS" };

export default async function RepOrderPage({ params, searchParams }: PageProps<"/rep/orders/[id]">) {
  const me = await requireRep();
  if (!me.salespersonId) return <RepNotLinked />;
  const { id } = await params;
  const sp = await searchParams;
  const orderId = Number(id);
  if (!Number.isInteger(orderId) || orderId <= 0) notFound();
  const o = await repOrder(me.salespersonId, orderId);
  if (!o) notFound(); // also what anyone else's order looks like
  const placed = sp.placed === "1";

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={o.no}
        subtitle={`${o.customer} · ${o.date}`}
        actions={
          <>
            <Link href="/rep/orders" className="btn">
              All orders
            </Link>
            <Link href={`/rep/orders/new?customer=${o.customerId}`} className="btn-primary">
              Order again
            </Link>
          </>
        }
      />
      {placed && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Order placed. Your administrator has been notified and will arrange delivery.
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
        <Badge label={o.badge.label} tone={o.badge.tone} />
        <span className="text-slate-500">
          Total <b className="text-lg font-semibold tabular-nums text-slate-900">{fmtMoney(o.total)}</b>
        </span>
        {o.phone && (
          <a className="text-sky-700 hover:underline" href={`tel:${o.phone}`}>
            Call shop · {o.phone}
          </a>
        )}
        {o.remarks && <span className="basis-full text-slate-600">Note: {o.remarks}</span>}
      </div>

      <Card title="Items">
        <ul className="divide-y divide-slate-100 md:hidden">
          {o.lines.map((l) => (
            <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="font-medium text-slate-900">{l.item}</div>
                <div className="text-xs text-slate-500">
                  {fmtQty(l.qty, l.ppc)} × {fmtMoney(l.rate)}/pc
                </div>
                <div className={`text-xs ${l.invoiced >= l.qty ? "text-emerald-700" : "text-slate-400"}`}>{l.invoiced ? `Delivered ${fmtQty(l.invoiced, l.ppc)}` : "Not delivered yet"}</div>
              </div>
              <div className="shrink-0 font-semibold tabular-nums text-slate-900">{fmtMoney(l.amount)}</div>
            </li>
          ))}
        </ul>
        <div className="hidden overflow-x-auto md:block">
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Qty</th>
                <th className="num">Rate / pc</th>
                <th className="num">Amount</th>
                <th className="num">Delivered</th>
              </tr>
            </thead>
            <tbody>
              {o.lines.map((l) => (
                <tr key={l.id}>
                  <td>
                    <div className="font-medium">{l.item}</div>
                    <div className="text-xs text-slate-400">{l.code}</div>
                  </td>
                  <td className="num whitespace-nowrap">{fmtQty(l.qty, l.ppc)}</td>
                  <td className="num">{fmtMoney(l.rate)}</td>
                  <td className="num whitespace-nowrap font-medium">{fmtMoney(l.amount)}</td>
                  <td className={`num whitespace-nowrap ${l.invoiced >= l.qty ? "text-emerald-700" : "text-slate-500"}`}>{l.invoiced ? fmtQty(l.invoiced, l.ppc) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {o.bills.length > 0 && (
        <Card title="Bills raised for this order" className="mt-4">
          <ul className="divide-y divide-slate-100">
            {o.bills.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900">{b.no}</div>
                  <div className="text-xs text-slate-500">{b.date}</div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="font-semibold tabular-nums">{fmtMoney(b.total)}</div>
                  <div className={`text-xs font-medium ${b.open > 0 ? "text-amber-700" : "text-emerald-700"}`}>{b.open > 0 ? `${fmtMoney(b.open)} unpaid` : "Paid"}</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
