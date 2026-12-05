import { ChevronRightIcon, PlusIcon, ThumbsUpIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SalesColumns } from "@/components/DashboardCharts";
import { RepNotLinked } from "@/components/RepNotLinked";
import { Badge } from "@/components/ui";
import { fmtMoney, fmtQty, rsShort } from "@/lib/docs-meta";
import { requireRep } from "@/server/auth/dal";
import { repDashboard } from "@/server/rep";

export const metadata: Metadata = { title: "Home · Bayyan" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const SERIES = "var(--primary)";

function longDate(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function Delta({ now, before, label }: { now: number; before: number; label: string }) {
  if (!before) return <span className="text-muted-foreground">Nothing {label}</span>;
  const p = ((now - before) / Math.abs(before)) * 100;
  return (
    <span className={`inline-flex items-center gap-1 ${p >= 0 ? "text-emerald-700" : "text-red-700"}`}>
      {p >= 0 ? <TrendingUpIcon className="size-3.5" /> : <TrendingDownIcon className="size-3.5" />} {Math.abs(p).toFixed(0)}% <span className="text-muted-foreground">vs {label}</span>
    </span>
  );
}

function Kpi({ label, value, sub, href, tone }: { label: string; value: string; sub?: ReactNode; href?: string; tone?: "red" | "amber" }) {
  const body = (
    <div className={`h-full rounded-xl border bg-card px-3.5 py-3 shadow-xs sm:px-4 ${href ? "transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md active:translate-y-0" : ""}`}>
      <div className="truncate text-xs font-medium text-muted-foreground">{label}</div>
      <div className={`mt-1 truncate text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : "text-foreground"}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs">{sub}</div>}
    </div>
  );
  return href ? (
    <Link href={href} className="block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {body}
    </Link>
  ) : (
    body
  );
}

function Panel({ title, href, children, className = "" }: { title: string; href?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`overflow-hidden rounded-xl border bg-card shadow-xs ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="min-w-0 truncate text-sm font-semibold text-foreground">{title}</h2>
        {href && (
          <Link className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-primary hover:underline" href={href}>
            See all <ChevronRightIcon className="size-3.5" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function BarList({ rows, empty }: { rows: { key: number; label: string; value: number; sub?: string; href?: string }[]; empty: string }) {
  if (!rows.length) return <div className="px-4 py-8 text-center text-sm text-muted-foreground">{empty}</div>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-3 px-4 py-3">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            {r.href ? (
              <Link className="truncate text-foreground hover:text-primary hover:underline" href={r.href}>
                {r.label}
              </Link>
            ) : (
              <span className="truncate text-foreground">{r.label}</span>
            )}
            <span className="shrink-0 font-medium tabular-nums text-foreground">
              {fmtMoney(r.value)}
              {r.sub && <span className="ml-1 text-xs font-normal text-muted-foreground">{r.sub}</span>}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: SERIES }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function RepHome() {
  const me = await requireRep();
  if (!me.salespersonId) return <RepNotLinked />;
  const d = await repDashboard(me.salespersonId);
  const booked30 = d.daily.reduce((s, x) => s + x.booked, 0);
  const billed30 = d.daily.reduce((s, x) => s + x.billed, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {greeting()}, {me.name.split(" ")[0]}
          </h1>
          <p className="text-sm text-muted-foreground">{longDate(d.today)}</p>
        </div>
        <Link href="/rep/orders/new" className="btn-primary h-11 w-full px-4 text-base sm:w-auto">
          <PlusIcon /> New order
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <Kpi
          label="Orders booked this month"
          value={fmtMoney(d.bookedMonth)}
          sub={
            <>
              <Delta now={d.bookedMonth} before={d.bookedLastMtd} label="last month" />
              {d.ordersMonth > 0 && <span className="text-muted-foreground"> · {d.ordersMonth} orders</span>}
            </>
          }
          href="/rep/orders"
        />
        <Kpi
          label="Booked today"
          value={fmtMoney(d.bookedToday)}
          sub={<span className="text-muted-foreground">{d.ordersToday ? `${d.ordersToday} order${d.ordersToday === 1 ? "" : "s"}` : "No orders yet today"}</span>}
          href="/rep/orders"
        />
        <Kpi label="Billed this month" value={fmtMoney(d.billedMonth)} sub={<Delta now={d.billedMonth} before={d.billedLastMtd} label="last month" />} />
        <Kpi label="Cash collected this month" value={fmtMoney(d.collectedMonth)} sub={<span className="text-muted-foreground">From your shops</span>} />
        <Kpi
          label="Waiting for delivery"
          value={fmtMoney(d.toDeliverAmt)}
          sub={
            <span className="text-muted-foreground">
              {d.toDeliver} order{d.toDeliver === 1 ? "" : "s"}
            </span>
          }
          href="/rep/orders?show=pending"
        />
        <Kpi
          label="Your shops owe"
          value={fmtMoney(d.owed)}
          sub={d.overdue.length ? <span className="font-medium text-red-700">{d.overdue.length}+ overdue bills</span> : <span className="text-emerald-700">Nothing overdue</span>}
          tone={d.overdue.length ? "red" : undefined}
          href="/rep/shops"
        />
        <Kpi
          label="Shops ordered this month"
          value={`${d.shopsOrdered} of ${d.shops}`}
          sub={<span className="text-muted-foreground">{d.shops - d.shopsOrdered > 0 ? `${d.shops - d.shopsOrdered} yet to visit` : "All shops covered"}</span>}
          href="/rep/shops"
        />
        <Kpi label="Avg booked / day (30 days)" value={`Rs ${rsShort(booked30 / 30)}`} sub={<span className="text-muted-foreground">Billed {fmtMoney(billed30)}</span>} />
      </div>

      <Panel title="Orders booked · last 30 days" href="/rep/orders">
        <div className="px-2 pb-2 pt-3">
          <SalesColumns data={d.daily.map((x) => ({ day: x.day, sales: x.booked, collected: x.billed }))} labels={{ main: "Booked", other: "Billed" }} />
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Recent orders" href="/rep/orders">
          {d.recent.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              No orders yet.{" "}
              <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/rep/orders/new">
                Book your first one
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {d.recent.map((o) => (
                <li key={o.id}>
                  <Link href={`/rep/orders/${o.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50 active:bg-muted">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">{o.party}</div>
                      <div className="text-xs text-muted-foreground">
                        {o.no} · {o.date}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-medium tabular-nums">{fmtMoney(o.total)}</div>
                      <Badge label={o.badge.label} tone={o.badge.tone} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Chase · overdue bills of your shops" href="/rep/shops">
          {d.overdue.length === 0 ? (
            <div className="flex items-center justify-center gap-1.5 px-4 py-8 text-center text-sm text-emerald-700">
              <ThumbsUpIcon className="size-4" /> No overdue bills
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {d.overdue.map((o) => (
                <li key={o.id} className="flex min-h-14 items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-foreground">{o.customer}</div>
                    <div className="text-xs text-muted-foreground">{o.no}</div>
                  </div>
                  <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 ring-1 ring-red-600/20 ring-inset">{o.days}d late</span>
                  <span className="shrink-0 text-right text-sm font-medium tabular-nums sm:w-24">{fmtMoney(o.open)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Top shops this month" href="/rep/shops">
          <BarList
            empty="No orders this month yet."
            rows={d.topShops.map((x) => ({ key: x.id, label: x.name, value: x.total, sub: `${x.orders} order${x.orders === 1 ? "" : "s"}`, href: `/rep/orders/new?customer=${x.id}` }))}
          />
        </Panel>

        <Panel title="Top items this month">
          <BarList empty="No orders this month yet." rows={d.topItems.map((x) => ({ key: x.id, label: x.name, value: x.total, sub: fmtQty(x.qty, x.ppc) }))} />
        </Panel>
      </div>
    </div>
  );
}
