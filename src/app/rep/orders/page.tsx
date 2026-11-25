import type { Metadata } from "next";
import Link from "next/link";
import { RepNotLinked } from "@/components/RepNotLinked";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { fmtMoney } from "@/lib/docs-meta";
import { requireRep } from "@/server/auth/dal";
import { ORDER_FILTERS, repOrders, type OrderFilter } from "@/server/rep";

export const metadata: Metadata = { title: "My orders · DMS" };

export default async function RepOrdersPage({ searchParams }: PageProps<"/rep/orders">) {
  const me = await requireRep();
  if (!me.salespersonId) return <RepNotLinked />;
  const sp = await searchParams;
  const show = (typeof sp.show === "string" && sp.show in ORDER_FILTERS ? sp.show : "all") as OrderFilter;
  const all = await repOrders(me.salespersonId);
  const rows = show === "all" ? all : all.filter((o) => o.filter === show);
  const count = (f: OrderFilter) => (f === "all" ? all.length : all.filter((o) => o.filter === f).length);
  const total = rows.filter((o) => o.filter !== "cancelled").reduce((s, o) => s + o.total, 0);

  return (
    <>
      <PageHeader
        title="My orders"
        subtitle={rows.length ? `${rows.length} order${rows.length === 1 ? "" : "s"} · ${fmtMoney(total)}` : undefined}
      />
      <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter orders">
        {(Object.keys(ORDER_FILTERS) as OrderFilter[]).map((f) => (
          <Link
            key={f}
            href={f === "all" ? "/rep/orders" : `/rep/orders?show=${f}`}
            role="tab"
            aria-selected={show === f}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${show === f ? "border-sky-600 bg-sky-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-sky-300"}`}
          >
            {ORDER_FILTERS[f]} <span className={show === f ? "text-sky-100" : "text-slate-400"}>{count(f)}</span>
          </Link>
        ))}
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {rows.length === 0 ? (
          <Empty>No orders here yet.</Empty>
        ) : (
          <>
          <ul className="divide-y divide-slate-100 md:hidden">
            {rows.map((o) => (
              <li key={o.id}>
                <Link href={`/rep/orders/${o.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-slate-900">{o.party}</div>
                    <div className="text-xs text-slate-500">
                      {o.no} · {o.date}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-semibold tabular-nums text-slate-900">{fmtMoney(o.total)}</div>
                    <div className="mt-0.5">
                      <Badge label={o.badge.label} tone={o.badge.tone} />
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
          <table className="tbl hidden md:table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Shop</th>
                <th>Date</th>
                <th className="num">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50">
                  <td>
                    <Link className="font-medium text-sky-700 hover:underline" href={`/rep/orders/${o.id}`}>
                      {o.no}
                    </Link>
                  </td>
                  <td>{o.party}</td>
                  <td className="whitespace-nowrap text-slate-500">{o.date}</td>
                  <td className="num whitespace-nowrap font-medium">{fmtMoney(o.total)}</td>
                  <td>
                    <Badge label={o.badge.label} tone={o.badge.tone} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
      </div>
    </>
  );
}
