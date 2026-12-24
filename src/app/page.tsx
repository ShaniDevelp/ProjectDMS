import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  BanknoteIcon,
  ClipboardListIcon,
  HandCoinsIcon,
  PackageIcon,
  PackageOpenIcon,
  ReceiptTextIcon,
  ScaleIcon,
  ShoppingCartIcon,
  StoreIcon,
  TagIcon,
  ThumbsUpIcon,
  TrendingDownIcon,
  TrendingUpIcon,
  TruckIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AppDownload } from "@/components/AppDownload";
import { SalesColumns } from "@/components/DashboardCharts";
import { EmptyState, NextActionLink } from "@/components/DmsListKit";
import { customerLedgerHref } from "@/components/ui";
import { currentRelease } from "@/lib/app-release";
import { docHref, fmtMoney, fmtQty, rsShort } from "@/lib/docs-meta";
import { cn } from "@/lib/utils";
import { getCurrentUser } from "@/server/auth/dal";
import { cashSummary, raiseCashAlerts } from "@/server/cash-check";
import { dashboard } from "@/server/queries";
import { reorderCount } from "@/server/reorder";

const SERIES = "var(--primary)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const QUICK: { href: string; label: string; icon: LucideIcon; primary?: boolean }[] = [
  { href: "/docs/sales_order/new", label: "New sales order", icon: ClipboardListIcon, primary: true },
  { href: "/docs/receipt/new", label: "Receive payment", icon: BanknoteIcon },
  { href: "/docs/purchase_order/new", label: "Purchase order", icon: ShoppingCartIcon },
  { href: "/docs/grn/new", label: "Receive goods", icon: PackageOpenIcon },
  { href: "/docs/supplier_payment/new", label: "Pay supplier", icon: HandCoinsIcon },
  { href: "/docs/stock_transfer/new", label: "Stock transfer", icon: TruckIcon },
  { href: "/docs/stock_adjustment/new", label: "Adjust stock", icon: ScaleIcon },
  { href: "/masters/customers?new=1", label: "Add shop", icon: StoreIcon },
  { href: "/masters/items?new=1", label: "Add item", icon: TagIcon },
];

/** Aging buckets: warmer = later. Status-style colours, always shown with their label. */
const AGING = [
  { k: "notDue", label: "Not due", color: "#10b981" },
  { k: "d1_15", label: "1–15 days", color: "#fbbf24" },
  { k: "d16_30", label: "16–30", color: "#f59e0b" },
  { k: "d31_60", label: "31–60", color: "#f97316" },
  { k: "d60_plus", label: "60+", color: "#dc2626" },
] as const;

function longDate(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** ▲ 12% / ▼ 8% against a previous figure. */
function Delta({ now, before, label }: { now: number; before: number; label: string }) {
  if (!before) return <span className="text-muted-foreground">No sales {label}</span>;
  const p = ((now - before) / Math.abs(before)) * 100;
  const up = p >= 0;
  const Icon = up ? TrendingUpIcon : TrendingDownIcon;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 rounded-full px-1.5 py-px font-medium",
          up ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400" : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400",
        )}
      >
        <Icon className="size-3" aria-hidden />
        {Math.abs(p).toFixed(0)}%
      </span>
      <span className="text-muted-foreground">vs {label}</span>
    </span>
  );
}

const KPI_TONE = {
  sky: "bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400",
  green: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400",
  amber: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400",
  violet: "bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-400",
} as const;

function Kpi({
  label,
  value,
  sub,
  href,
  tone,
  icon: Icon,
  iconTone = "sky",
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  href: string;
  tone?: "red" | "amber";
  icon: LucideIcon;
  iconTone?: keyof typeof KPI_TONE;
}) {
  return (
    <Link
      href={href}
      className="group block rounded-xl border bg-card px-4 py-3.5 shadow-xs outline-none transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", KPI_TONE[iconTone])} aria-hidden>
            <Icon className="size-4" />
          </span>
          <div className="truncate text-xs font-medium text-muted-foreground">{label}</div>
        </div>
        <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground/40 transition group-hover:text-sky-600" aria-hidden />
      </div>
      <div className={cn("mt-2.5 whitespace-nowrap text-2xl font-semibold tracking-tight tabular-nums", tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : "text-foreground")}>
        {value}
      </div>
      {sub && <div className="mt-1 text-xs">{sub}</div>}
    </Link>
  );
}

function Panel({ title, href, children, className = "" }: { title: string; href?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs", className)}>
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {href && (
          <Link className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400" href={href}>
            See all <ArrowRightIcon className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** Horizontal bars, one series, values labelled directly. */
function BarList({ rows, empty }: { rows: { key: string | number; label: ReactNode; value: number; sub?: string; href?: string }[]; empty: string }) {
  if (!rows.length) return <EmptyState icon={PackageIcon} title={empty} />;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-3.5 px-4 py-4">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            {r.href ? (
              <Link className="truncate text-foreground hover:text-sky-700 hover:underline" href={r.href}>
                {r.label}
              </Link>
            ) : (
              <span className="truncate text-foreground">{r.label}</span>
            )}
            <span className="shrink-0 font-medium tabular-nums">
              {fmtMoney(r.value)}
              {r.sub && <span className="ml-1 text-xs font-normal text-muted-foreground">{r.sub}</span>}
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${(r.value / max) * 100}%`, background: SERIES }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function Dashboard() {
  const user = await getCurrentUser();
  if (user) await raiseCashAlerts(user.distributorId);
  const [d, reorder, cash] = await Promise.all([dashboard(), reorderCount(), cashSummary()]);
  const overdueTotal = d.aging.d1_15 + d.aging.d16_30 + d.aging.d31_60 + d.aging.d60_plus;
  const agingTotal = overdueTotal + d.aging.notDue;
  const marginPct = d.salesMonth ? (d.marginMonth / d.salesMonth) * 100 : 0;
  const sales30 = d.daily.reduce((s, x) => s + x.sales, 0);
  const coll30 = d.daily.reduce((s, x) => s + x.collected, 0);

  const todo = [
    { n: cash.late, label: `delivery cash not handed in · ${fmtMoney(cash.lateAmount)}`, href: "/deliveries/cash", tone: "red" },
    { n: d.todo.invoicesOverdue, label: "overdue bills to collect", href: "/reports/aging?show=overdue&sort=late", tone: "red" },
    { n: reorder.count, label: reorder.urgent ? `items to reorder · ${reorder.urgent} urgent` : "items to reorder", href: "/reorder", tone: reorder.urgent ? "red" : "amber" },
    { n: d.todo.ordersToDeliver, label: "sales orders to deliver", href: "/docs/sales_order?sort=pending", tone: "amber" },
    { n: d.todo.billsDue, label: "supplier bills due in 7 days", href: "/docs/purchase_bill?sort=due", tone: "amber" },
    { n: d.todo.lowItems, label: "items running low", href: "/reports/stock?show=low", tone: "amber" },
    { n: d.todo.batchesExpiring, label: "batches expiring in 30 days", href: "/reports/stock?show=expiring#batches", tone: "amber" },
    { n: d.todo.posToReceive, label: "purchase orders to receive", href: "/docs/purchase_order?sort=pending", tone: "sky" },
    { n: d.todo.grnsToBill, label: "goods receipts to bill", href: "/docs/grn?sort=pending", tone: "sky" },
    { n: d.todo.overLimit, label: "shops over credit limit", href: "/masters/customers?show=over", tone: "red" },
    { n: d.todo.drafts, label: "drafts not submitted", href: "/docs/sales_order?status=Draft", tone: "slate" },
  ].filter((t) => t.n > 0);
  const TONE: Record<string, string> = {
    red: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400",
    amber: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400",
    sky: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-400",
    slate: "bg-muted text-muted-foreground",
  };

  const release = currentRelease();

  return (
    <div className="space-y-5">
      {/* ───── Header ───── */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">{longDate(d.today)}</p>
        </div>
        <AppDownload apkUrl={release.url} meta={[release.version && `v${release.version}`, release.size].filter(Boolean).join(" · ")} />
      </div>

      {/* ───── Quick actions ───── */}
      <nav aria-label="Quick actions" className="grid grid-cols-2 gap-2 sm:grid-cols-5 xl:grid-cols-10">
        {QUICK.map((a) => {
          const Icon = a.icon;
          return (
            <Link
              key={a.href}
              href={a.href}
              className={cn(
                "group flex flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-3 text-center text-xs font-medium shadow-xs outline-none transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50",
                a.primary ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90" : "bg-card text-foreground hover:border-sky-300",
              )}
            >
              <span
                className={cn(
                  "flex size-8 items-center justify-center rounded-lg transition-colors",
                  a.primary ? "bg-white/15" : "bg-sky-50 text-sky-600 group-hover:bg-sky-100 dark:bg-sky-500/10 dark:text-sky-400",
                )}
                aria-hidden
              >
                <Icon className="size-4" />
              </span>
              {a.label}
            </Link>
          );
        })}
      </nav>

      {/* ───── KPIs ───── */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi
          label="Sales today"
          icon={ReceiptTextIcon}
          value={fmtMoney(d.salesToday)}
          sub={
            <>
              <Delta now={d.salesToday} before={d.salesYesterday} label="yesterday" />
              {d.invoicesToday > 0 && <span className="text-muted-foreground"> · {d.invoicesToday} bills</span>}
            </>
          }
          href="/reports/sales?period=today"
        />
        <Kpi
          label="Sales this month"
          icon={TrendingUpIcon}
          value={fmtMoney(d.salesMonth)}
          sub={<Delta now={d.salesMonth} before={d.salesLastMtd} label="last month" />}
          href="/reports/sales?period=month"
        />
        <Kpi
          label="Profit this month"
          icon={WalletIcon}
          iconTone="violet"
          value={fmtMoney(d.marginMonth)}
          sub={<span className="text-muted-foreground">{marginPct.toFixed(1)}% of sales</span>}
          href="/reports/sales?period=month&sort=margin"
          tone={d.marginMonth < 0 ? "red" : undefined}
        />
        <Kpi
          label="Collected this month"
          icon={BanknoteIcon}
          iconTone="green"
          value={fmtMoney(d.collectedMonth)}
          sub={<span className="text-muted-foreground">Today {fmtMoney(d.collectedToday)}</span>}
          href="/docs/receipt"
        />
        <Kpi
          label="Shops owe you"
          icon={StoreIcon}
          iconTone="amber"
          value={fmtMoney(d.receivable)}
          sub={overdueTotal > 0 ? <span className="font-medium text-red-700">{fmtMoney(overdueTotal)} overdue</span> : <span className="text-emerald-700">Nothing overdue</span>}
          href="/reports/aging"
        />
        <Kpi
          label="You owe suppliers"
          icon={HandCoinsIcon}
          iconTone="amber"
          value={fmtMoney(d.payable)}
          sub={d.payableDue > 0 ? <span className="font-medium text-amber-700">{fmtMoney(d.payableDue)} due in 7 days</span> : <span className="text-muted-foreground">Nothing due this week</span>}
          href="/masters/suppliers?show=owe"
        />
      </div>

      {/* ───── Sales trend + to-do ───── */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Sales · last 30 days" href="/reports/sales?period=month" className="lg:col-span-2">
          <div className="grid grid-cols-3 gap-2 px-4 pt-4 text-sm">
            {[
              { label: "Sales", value: fmtMoney(sales30), dot: SERIES },
              { label: "Collected", value: fmtMoney(coll30) },
              { label: "Avg / day", value: `Rs ${rsShort(sales30 / 30)}` },
            ].map((x) => (
              <div key={x.label} className="min-w-0 rounded-lg bg-muted/50 px-3 py-2">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {x.dot && <span className="size-2 rounded-sm" style={{ background: x.dot }} aria-hidden />}
                  {x.label}
                </div>
                <div className="truncate font-semibold tabular-nums">{x.value}</div>
              </div>
            ))}
          </div>
          <div className="px-2 pt-2 pb-2">
            <SalesColumns data={d.daily} />
          </div>
        </Panel>

        <Panel title="Needs attention">
          {todo.length === 0 ? (
            <EmptyState icon={ThumbsUpIcon} title="All clear" tone="good" />
          ) : (
            <ul className="divide-y">
              {todo.map((t) => (
                <li key={t.label}>
                  <Link href={t.href} className="group flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-muted/50">
                    <span className={cn("min-w-8 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums", TONE[t.tone])}>{t.n}</span>
                    <span className="flex-1 text-foreground/80">{t.label}</span>
                    <ArrowRightIcon className="size-4 text-muted-foreground/40 transition group-hover:translate-x-0.5 group-hover:text-sky-600" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* ───── Money owed + stock ───── */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Money owed by shops" href="/reports/aging">
          {agingTotal <= 0 ? (
            <EmptyState icon={ThumbsUpIcon} title="No one owes anything." tone="good" />
          ) : (
            <div className="px-4 py-4">
              <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
                {AGING.map((b) => {
                  const v = d.aging[b.k];
                  return v > 0 ? <div key={b.k} style={{ width: `${(v / agingTotal) * 100}%`, background: b.color }} title={`${b.label}: ${fmtMoney(v)}`} /> : null;
                })}
              </div>
              <ul className="mt-3 space-y-0.5 text-sm">
                {AGING.map((b) => (
                  <li key={b.k}>
                    <Link className="-mx-2 flex items-center gap-2 rounded-md px-2 py-1 transition-colors hover:bg-muted/60" href={`/reports/aging?bucket=${b.k === "notDue" ? "not_due" : b.k}`}>
                      <span className="size-2.5 rounded-sm" style={{ background: b.color }} />
                      <span className="flex-1 text-muted-foreground">{b.label === "Not due" ? "Not due yet" : `${b.label} late`}</span>
                      <span className={cn("tabular-nums", d.aging[b.k] > 0 ? "font-medium text-foreground" : "text-muted-foreground/50")}>{fmtMoney(d.aging[b.k])}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel title="Top items this month" href="/reports/ledger?type=sales_invoice">
          <BarList
            empty="No sales this month yet."
            rows={d.topItems.map((x) => ({ key: x.id, label: x.name, value: x.total, sub: fmtQty(x.qty, x.ppc), href: `/reports/ledger?item=${x.id}&type=sales_invoice` }))}
          />
        </Panel>

        <Panel title="Top salespeople this month" href="/reports/sales?period=month">
          <BarList
            empty="No sales this month yet."
            rows={d.topSalespeople.map((x) => ({ key: x.id, label: x.name, value: x.total, href: `/masters/customers?rep=${x.id}` }))}
          />
        </Panel>
      </div>

      {/* ───── Act now ───── */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Collect first · overdue bills" href="/reports/aging?show=overdue&sort=late">
          {d.overdue.length === 0 ? (
            <EmptyState icon={ThumbsUpIcon} title="No overdue bills" tone="good" />
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <tbody>
                  {d.overdue.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <Link className="font-medium text-foreground hover:text-sky-700 hover:underline" href={customerLedgerHref(o.customerId)}>
                          {o.customer}
                        </Link>
                        <Link className="block text-xs text-muted-foreground hover:text-sky-700 hover:underline" href={docHref("sales_invoice", o.id)}>
                          {o.no}
                        </Link>
                      </td>
                      <td className="num whitespace-nowrap">
                        <span className="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-500/10 dark:text-red-400">{o.days}d late</span>
                      </td>
                      <td className="num whitespace-nowrap font-medium">{fmtMoney(o.open)}</td>
                      <td className="w-0 whitespace-nowrap text-right">
                        <NextActionLink href={`/docs/receipt/new?customer=${o.customerId}`} icon={BanknoteIcon}>
                          Receive
                        </NextActionLink>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Reorder · running low" href="/reports/stock?show=low">
          {d.low.length === 0 ? (
            <EmptyState icon={ThumbsUpIcon} title="Stock is above reorder level" tone="good" />
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <tbody>
                  {d.low.map((l) => {
                    const pctLeft = Math.max(0, Math.min(100, (l.qty / l.reorder) * 100));
                    return (
                      <tr key={l.id}>
                        <td>
                          <div className="font-medium text-foreground">{l.name}</div>
                          <div className="text-xs text-muted-foreground">{l.code}</div>
                        </td>
                        <td className="min-w-36">
                          <div className={cn("text-sm tabular-nums", l.qty <= 0 ? "font-medium text-red-700" : "text-amber-700")}>{l.qty <= 0 ? "Out of stock" : fmtQty(l.qty, l.ppc)}</div>
                          <div className="mt-1 flex items-center gap-2">
                            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                              <div className={cn("h-full rounded-full", l.qty <= 0 ? "bg-red-500" : "bg-amber-500")} style={{ width: `${pctLeft}%` }} />
                            </div>
                            <span className="text-xs text-muted-foreground">min {fmtQty(l.reorder, l.ppc)}</span>
                          </div>
                        </td>
                        <td className="w-0 whitespace-nowrap text-right">
                          <NextActionLink href="/docs/purchase_order/new" icon={ShoppingCartIcon}>
                            Order
                          </NextActionLink>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
