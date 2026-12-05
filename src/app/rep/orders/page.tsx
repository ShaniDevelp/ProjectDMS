import { ChevronRightIcon, ClipboardListIcon, PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RepNotLinked } from "@/components/RepNotLinked";
import { EmptyState } from "@/components/DmsListKit";
import { Badge, PageHeader } from "@/components/ui";
import { fmtMoney } from "@/lib/docs-meta";
import { requireRep } from "@/server/auth/dal";
import { ORDER_FILTERS, repOrders, type OrderFilter } from "@/server/rep";

export const metadata: Metadata = { title: "My orders · Bayyan" };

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
        actions={
          <Link href="/rep/orders/new" className="btn-primary h-10">
            <PlusIcon /> New order
          </Link>
        }
      />
      <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter orders">
        {(Object.keys(ORDER_FILTERS) as OrderFilter[]).map((f) => (
          <Link
            key={f}
            href={f === "all" ? "/rep/orders" : `/rep/orders?show=${f}`}
            role="tab"
            aria-selected={show === f}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors ${show === f ? "border-foreground bg-foreground text-background shadow-sm" : "border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"}`}
          >
            {ORDER_FILTERS[f]} <span className={`tabular-nums ${show === f ? "text-background/70" : "text-muted-foreground/70"}`}>{count(f)}</span>
          </Link>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {rows.length === 0 ? (
          <EmptyState icon={ClipboardListIcon} title="No orders here yet." />
        ) : (
          <>
          <ul className="divide-y md:hidden">
            {rows.map((o) => (
              <li key={o.id}>
                <Link href={`/rep/orders/${o.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors active:bg-muted">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">{o.party}</div>
                    <div className="text-xs text-muted-foreground">
                      {o.no} · {o.date}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-semibold tabular-nums text-foreground">{fmtMoney(o.total)}</div>
                    <div className="mt-0.5">
                      <Badge label={o.badge.label} tone={o.badge.tone} />
                    </div>
                  </div>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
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
                <tr key={o.id}>
                  <td>
                    <Link className="font-medium text-primary hover:underline" href={`/rep/orders/${o.id}`}>
                      {o.no}
                    </Link>
                  </td>
                  <td>{o.party}</td>
                  <td className="whitespace-nowrap text-muted-foreground">{o.date}</td>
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
