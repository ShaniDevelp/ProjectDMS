import {
  BanknoteIcon,
  ClipboardListIcon,
  HandCoinsIcon,
  PackageIcon,
  ReceiptTextIcon,
  StoreIcon,
  TruckIcon,
  Undo2Icon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import { Columns, Legend, SERIES_1, SERIES_2 } from "@/components/owner/OwnerCharts";
import { BarList, Delta, HealthBoard, Kpi, money, OwnerHeader, Panel, pct, rs, SplitBar, Stat, type HealthItem, type HealthState } from "@/components/owner/OwnerKit";
import { cn } from "@/lib/utils";
import { requireOwner } from "@/server/auth/dal";
import { ownerOverview, resolveOwnerPeriod } from "@/server/owner";

export const metadata: Metadata = { title: "Overview · Bayyan" };

const AGING = [
  { k: "notDue", label: "Not due yet", color: "#10b981" },
  { k: "d1_15", label: "1–15 days late", color: "#fbbf24" },
  { k: "d16_30", label: "16–30 days late", color: "#f59e0b" },
  { k: "d31_60", label: "31–60 days late", color: "#f97316" },
  { k: "d60_plus", label: "60+ days late", color: "#dc2626" },
] as const;

const METHODS = [
  { k: "cash", label: "Cash", color: SERIES_1 },
  { k: "bank", label: "Bank", color: SERIES_2 },
  { k: "cheque", label: "Cheque", color: "#00b894" },
] as const;

/** Higher is better: good at or above `good`, watch at or above `watch`. */
const up = (v: number, good: number, watch: number): HealthState => (v >= good ? "good" : v >= watch ? "watch" : "bad");
/** Lower is better. */
const down = (v: number, good: number, watch: number): HealthState => (v <= good ? "good" : v <= watch ? "watch" : "bad");
const POINTS: Record<HealthState, number> = { good: 100, watch: 60, bad: 20 };

export default async function OwnerOverview({ searchParams }: PageProps<"/owner">) {
  const me = await requireOwner();
  const p = resolveOwnerPeriod(await searchParams);
  const d = await ownerOverview(p, me.distributorId);
  const { cur, prev } = d;

  const netSales = cur.sales - cur.returns;
  const margin = pct(cur.profit, cur.sales);
  const collectionRate = pct(cur.collected, cur.sales);
  const overdueShare = pct(d.overdue, d.receivable);
  const returnRate = pct(cur.returns, cur.sales);
  const reach = pct(d.activeShops30, d.shops);
  const stockState: HealthState = d.stockDays === null ? "watch" : d.stockDays <= 60 && d.stockDays >= 10 ? "good" : d.stockDays <= 120 ? "watch" : "bad";

  const health: HealthItem[] = [
    { label: "Collection rate", value: `${collectionRate.toFixed(0)}%`, state: cur.sales ? up(collectionRate, 90, 70) : "watch", gauge: collectionRate },
    { label: "Overdue share", value: `${overdueShare.toFixed(0)}%`, state: down(overdueShare, 15, 35), gauge: overdueShare },
    { label: "Gross margin", value: `${margin.toFixed(1)}%`, state: cur.sales ? up(margin, 8, 4) : "watch", gauge: margin * 5 },
    { label: "Returns", value: `${returnRate.toFixed(1)}%`, state: down(returnRate, 2, 5), gauge: returnRate * 10 },
    { label: "Days to get paid", value: d.dso === null ? "—" : `${Math.round(d.dso)} days`, state: d.dso === null ? "watch" : down(d.dso, 30, 60), gauge: d.dso === null ? 0 : (d.dso / 90) * 100 },
    { label: "Stock cover", value: d.stockDays === null ? "—" : `${Math.round(d.stockDays)} days`, state: stockState, gauge: d.stockDays === null ? 0 : (d.stockDays / 120) * 100 },
    { label: "Shops buying (30 days)", value: `${d.activeShops30} of ${d.shops}`, state: up(reach, 60, 35), gauge: reach },
  ];
  const score = Math.round(health.reduce((a, h) => a + POINTS[h.state], 0) / health.length);

  const trendLabel = d.trendDaily ? "Sales per day" : "Sales per month";
  const position: { label: string; value: number; icon: LucideIcon; tone?: string; sub?: string }[] = [
    { label: "Shops owe you", value: d.receivable, icon: StoreIcon, sub: d.overdue > 0 ? `${money(d.overdue)} overdue` : undefined, tone: d.over60 > 0 ? "text-red-700 dark:text-red-400" : undefined },
    { label: "You owe suppliers", value: d.payable, icon: HandCoinsIcon, sub: d.payableOverdue > 0 ? `${money(d.payableOverdue)} past due` : undefined },
    { label: "Stock value", value: d.stockValue, icon: PackageIcon, sub: d.lowItems ? `${d.lowItems} items running low` : undefined },
    { label: "Orders not yet delivered", value: d.ordersOpenValue, icon: ClipboardListIcon, sub: d.ordersOpen ? `${d.ordersOpen} orders` : undefined },
    { label: "Cash with riders", value: d.riderCash.pending, icon: TruckIcon, sub: d.riderCash.late ? `${money(d.riderCash.lateAmount)} late` : undefined, tone: d.riderCash.late ? "text-red-700 dark:text-red-400" : undefined },
  ];

  return (
    <div className="space-y-5">
      <OwnerHeader title="Business overview" path="/owner" period={p} />

      <HealthBoard score={score} items={health} />

      {/* ───── Headline numbers ───── */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Kpi hero label="Sales" icon={ReceiptTextIcon} value={money(cur.sales)} sub={<Delta now={cur.sales} before={prev.sales} />} />
        <Kpi
          label="Gross profit"
          icon={WalletIcon}
          tone="green"
          value={money(cur.profit)}
          valueTone={cur.profit < 0 ? "red" : undefined}
          sub={
            <span className="inline-flex flex-wrap items-center gap-1">
              <span className="font-medium text-foreground">{margin.toFixed(1)}%</span>
              <Delta now={cur.profit} before={prev.profit} />
            </span>
          }
        />
        <Kpi label="Collected" icon={BanknoteIcon} tone="sky" value={money(cur.collected)} sub={<Delta now={cur.collected} before={prev.collected} />} />
        <Kpi label="Returns" icon={Undo2Icon} tone="amber" value={money(cur.returns)} sub={<Delta now={cur.returns} before={prev.returns} invert />} />
        <Kpi
          label="Orders booked"
          icon={ClipboardListIcon}
          tone="primary"
          value={String(cur.orders)}
          sub={
            <span className="inline-flex flex-wrap items-center gap-1">
              <span className="text-muted-foreground">{rs(cur.orderValue)}</span>
              <Delta now={cur.orders} before={prev.orders} />
            </span>
          }
        />
        <Kpi
          label="Shops that bought"
          icon={StoreIcon}
          tone="sky"
          value={String(cur.buyingShops)}
          sub={
            <span className="inline-flex flex-wrap items-center gap-1">
              {cur.newShops > 0 && <span className="text-muted-foreground">+{cur.newShops} new</span>}
              <Delta now={cur.buyingShops} before={prev.buyingShops} />
            </span>
          }
        />
      </div>

      {/* ───── Trend + money position ───── */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title={trendLabel} className="lg:col-span-2">
          <div className="grid grid-cols-2 gap-2 px-4 pt-4 text-sm sm:grid-cols-4">
            <Stat label="Net sales" value={money(netSales)} />
            <Stat label="Bills" value={String(cur.invoices)} />
            <Stat label="Average bill" value={cur.invoices ? money(Math.round(cur.sales / cur.invoices)) : "—"} />
            <Stat label="Per day" value={rs(cur.sales / p.days)} />
          </div>
          <div className="px-2 pt-2 pb-2">
            <Columns
              label={trendLabel}
              data={d.trend.map((t) => ({ key: t.key, values: [t.sales] }))}
              series={[{ name: "Sales", color: SERIES_1 }]}
              extra={{ name: "Collected", values: d.trend.map((t) => t.collected) }}
            />
          </div>
        </Panel>

        <Panel title="Where the money is">
          <ul className="divide-y">
            {position.map((x) => {
              const Icon = x.icon;
              return (
                <li key={x.label} className="flex items-center gap-3 px-4 py-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-hidden>
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-muted-foreground">{x.label}</div>
                    {x.sub && <div className={cn("truncate text-xs", x.tone ?? "text-amber-700 dark:text-amber-400")}>{x.sub}</div>}
                  </div>
                  <div className="shrink-0 text-right font-semibold tabular-nums">{money(x.value)}</div>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      {/* ───── 12 months + receivables ───── */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Last 12 months" className="lg:col-span-2" action={<Legend items={[{ name: "Sales", color: SERIES_1 }, { name: "Gross profit", color: SERIES_2 }]} />}>
          <div className="px-2 pt-3 pb-2">
            <Columns
              label="Sales and gross profit, last 12 months"
              data={d.months.map((m) => ({ key: m.key, values: [m.sales, m.profit] }))}
              series={[
                { name: "Sales", color: SERIES_1 },
                { name: "Gross profit", color: SERIES_2 },
              ]}
            />
          </div>
        </Panel>

        <Panel title="Money owed by shops">
          <div className="grid grid-cols-2 gap-2 px-4 pt-4">
            <Stat label="Total" value={money(d.receivable)} />
            <Stat label="Overdue" value={money(d.overdue)} tone={d.overdue > 0 ? "red" : "green"} />
          </div>
          <SplitBar parts={AGING.map((a) => ({ key: a.k, label: a.label, value: d.aging[a.k], color: a.color }))} />
        </Panel>
      </div>

      {/* ───── Areas, payments, cash flow ───── */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Sales by city">
          <BarList empty="No sales in this period" rows={d.areas.slice(0, 8).map((a) => ({ key: a.id, label: a.name, value: a.sales, sub: `${a.shops} shops` }))} />
        </Panel>

        <Panel title="How shops paid">
          <SplitBar parts={METHODS.map((m) => ({ key: m.k, label: m.label, value: d.methods[m.k] ?? 0, color: m.color }))} />
        </Panel>

        <Panel title="Cash in and out">
          <div className="space-y-4 px-4 py-4">
            {[
              { label: "Collected from shops", value: cur.collected, color: "#10b981" },
              { label: "Paid to suppliers", value: cur.paidSuppliers, color: SERIES_2 },
              { label: "Bought from suppliers", value: cur.purchases, color: SERIES_1 },
            ].map((x, _i, all) => {
              const max = Math.max(...all.map((a) => a.value), 1);
              return (
                <div key={x.label}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="text-muted-foreground">{x.label}</span>
                    <span className="font-medium tabular-nums">{money(x.value)}</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full" style={{ width: `${(x.value / max) * 100}%`, background: x.color }} />
                  </div>
                </div>
              );
            })}
            <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Net cash</span>
              <span className={cn("font-semibold tabular-nums", cur.collected - cur.paidSuppliers < 0 ? "text-red-700 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400")}>
                {money(cur.collected - cur.paidSuppliers)}
              </span>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
