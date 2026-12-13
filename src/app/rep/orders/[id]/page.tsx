import { ArrowLeftIcon, CircleCheckIcon, PackageIcon, PhoneIcon, ReceiptTextIcon, RepeatIcon, StickyNoteIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CardHeading } from "@/components/DmsListKit";
import { RepNotLinked } from "@/components/RepNotLinked";
import { Badge, Card, PageHeader } from "@/components/ui";
import { fmtMoney, fmtQty } from "@/lib/docs-meta";
import { requireRep } from "@/server/auth/dal";
import { OrderLocationView } from "@/components/OrderLocationView";
import { repOrder } from "@/server/rep";

export const metadata: Metadata = { title: "Order · Bayyan" };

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
            <Link href="/rep/orders" className="btn h-10 flex-1 sm:flex-none">
              <ArrowLeftIcon /> All orders
            </Link>
            <Link href={`/rep/orders/new?customer=${o.customerId}`} className="btn-primary h-10 flex-1 sm:flex-none">
              <RepeatIcon /> Order again
            </Link>
          </>
        }
      />
      {placed && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 animate-in fade-in-0 slide-in-from-top-1 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          <CircleCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Order placed. Your administrator has been notified and will arrange delivery.</span>
        </div>
      )}

      <div className="mb-4 rounded-xl border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Total</div>
            <div className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{fmtMoney(o.total)}</div>
          </div>
          <Badge label={o.badge.label} tone={o.badge.tone} />
        </div>
        {(o.phone || o.remarks || Boolean(o.location.loc_type)) && (
          <div className="mt-3 grid gap-2 border-t pt-3 text-sm">
            <OrderLocationView loc={o.location} />
            {o.phone && (
              <a className="btn h-11 w-full sm:w-auto sm:justify-self-start" href={`tel:${o.phone}`}>
                <PhoneIcon /> Call shop · {o.phone}
              </a>
            )}
            {o.remarks && (
              <p className="flex items-start gap-2 text-muted-foreground">
                <StickyNoteIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="min-w-0 break-words">Note: {o.remarks}</span>
              </p>
            )}
          </div>
        )}
      </div>

      <Card title={<CardHeading icon={PackageIcon}>Items</CardHeading>}>
        <ul className="divide-y md:hidden">
          {o.lines.map((l) => (
            <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="font-medium text-foreground">{l.item}</div>
                <div className="text-xs text-muted-foreground">
                  {fmtQty(l.qty, l.ppc)} × {fmtMoney(l.rate)}/pc
                </div>
                <div className={`mt-0.5 text-xs ${l.invoiced >= l.qty ? "font-medium text-emerald-700" : "text-muted-foreground"}`}>{l.invoiced ? `Delivered ${fmtQty(l.invoiced, l.ppc)}` : "Not delivered yet"}</div>
              </div>
              <div className="shrink-0 font-semibold tabular-nums text-foreground">{fmtMoney(l.amount)}</div>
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
                    <div className="text-xs text-muted-foreground">{l.code}</div>
                  </td>
                  <td className="num whitespace-nowrap">{fmtQty(l.qty, l.ppc)}</td>
                  <td className="num">{fmtMoney(l.rate)}</td>
                  <td className="num whitespace-nowrap font-medium">{fmtMoney(l.amount)}</td>
                  <td className={`num whitespace-nowrap ${l.invoiced >= l.qty ? "text-emerald-700" : "text-muted-foreground"}`}>{l.invoiced ? fmtQty(l.invoiced, l.ppc) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {o.bills.length > 0 && (
        <Card title={<CardHeading icon={ReceiptTextIcon}>Bills raised for this order</CardHeading>} className="mt-4">
          <ul className="divide-y">
            {o.bills.map((b) => (
              <li key={b.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-foreground">{b.no}</div>
                  <div className="text-xs text-muted-foreground">{b.date}</div>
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
