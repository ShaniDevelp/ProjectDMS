import Link from "next/link";
import type { ReactNode } from "react";
import { SalesColumns } from "@/components/DashboardCharts";
import { customerLedgerHref } from "@/components/ui";
import { docHref, fmtMoney, fmtQty, rsShort } from "@/lib/docs-meta";
import { dashboard } from "@/server/queries";

const SERIES = "#2a78d6";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const QUICK: { href: string; label: string; icon: string; primary?: boolean }[] = [
  { href: "/docs/sales_invoice/new", label: "New invoice", icon: "🧾", primary: true },
  { href: "/docs/sales_order/new", label: "Sales order", icon: "📝" },
  { href: "/docs/receipt/new", label: "Receive payment", icon: "💵" },
  { href: "/docs/purchase_order/new", label: "Purchase order", icon: "🛒" },
  { href: "/docs/grn/new", label: "Receive goods", icon: "📦" },
  { href: "/docs/supplier_payment/new", label: "Pay supplier", icon: "💸" },
  { href: "/docs/stock_transfer/new", label: "Load van", icon: "🚚" },
  { href: "/docs/stock_adjustment/new", label: "Adjust stock", icon: "⚖️" },
  { href: "/masters/customers?new=1", label: "Add shop", icon: "🏪" },
  { href: "/masters/items?new=1", label: "Add item", icon: "🏷️" },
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
  if (!before) return <span className="text-slate-400">No sales {label}</span>;
  const p = ((now - before) / Math.abs(before)) * 100;
  return (
    <span className={p >= 0 ? "text-emerald-700" : "text-red-700"}>
      {p >= 0 ? "▲" : "▼"} {Math.abs(p).toFixed(0)}% <span className="text-slate-400">vs {label}</span>
    </span>
  );
}

function Kpi({ label, value, sub, href, tone }: { label: string; value: string; sub?: ReactNode; href: string; tone?: "red" | "amber" }) {
  return (
    <Link href={href} className="group block rounded-xl border border-slate-200 bg-white px-4 py-3 transition hover:border-sky-300 hover:shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="truncate text-xs font-medium text-slate-500">{label}</div>
        <span className="text-xs text-slate-300 group-hover:text-sky-600">→</span>
      </div>
      <div className={`mt-1 whitespace-nowrap text-2xl font-semibold tabular-nums ${tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : "text-slate-900"}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs">{sub}</div>}
    </Link>
  );
}

function Panel({ title, href, children, className = "" }: { title: string; href?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`overflow-hidden rounded-xl border border-slate-200 bg-white ${className}`}>
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
        {href && (
          <Link className="text-xs text-sky-700 hover:underline" href={href}>
            See all →
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** Horizontal bars, one series, values labelled directly. */
function BarList({ rows, empty }: { rows: { key: string | number; label: ReactNode; value: number; sub?: string; href?: string }[]; empty: string }) {
  if (!rows.length) return <div className="px-4 py-8 text-center text-sm text-slate-400">{empty}</div>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-3 px-4 py-3">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            {r.href ? (
              <Link className="truncate text-slate-800 hover:text-sky-700 hover:underline" href={r.href}>
                {r.label}
              </Link>
            ) : (
              <span className="truncate text-slate-800">{r.label}</span>
            )}
            <span className="shrink-0 font-medium tabular-nums text-slate-900">
              {fmtMoney(r.value)}
              {r.sub && <span className="ml-1 text-xs font-normal text-slate-400">{r.sub}</span>}
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: SERIES }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function Dashboard() {
  const d = await dashboard();
  const overdueTotal = d.aging.d1_15 + d.aging.d16_30 + d.aging.d31_60 + d.aging.d60_plus;
  const agingTotal = overdueTotal + d.aging.notDue;
  const marginPct = d.salesMonth ? (d.marginMonth / d.salesMonth) * 100 : 0;
  const sales30 = d.daily.reduce((s, x) => s + x.sales, 0);
  const coll30 = d.daily.reduce((s, x) => s + x.collected, 0);

  const todo = [
    { n: d.todo.invoicesOverdue, label: "overdue bills to collect", href: "/reports/aging?show=overdue&sort=late", tone: "red" },
    { n: d.todo.ordersToDeliver, label: "sales orders to deliver", href: "/docs/sales_order?sort=pending", tone: "amber" },
    { n: d.todo.billsDue, label: "supplier bills due in 7 days", href: "/docs/purchase_bill?sort=due", tone: "amber" },
    { n: d.todo.lowItems, label: "items running low", href: "/reports/stock?show=low", tone: "amber" },
    { n: d.todo.batchesExpiring, label: "batches expiring in 30 days", href: "/reports/stock?show=expiring#batches", tone: "amber" },
    { n: d.todo.posToReceive, label: "purchase orders to receive", href: "/docs/purchase_order?sort=pending", tone: "sky" },
    { n: d.todo.grnsToBill, label: "goods receipts to bill", href: "/docs/grn?sort=pending", tone: "sky" },
    { n: d.todo.overLimit, label: "shops over credit limit", href: "/masters/customers?show=over", tone: "red" },
    { n: d.todo.drafts, label: "drafts not submitted", href: "/docs/sales_invoice?status=Draft", tone: "slate" },
  ].filter((t) => t.n > 0);
  const TONE: Record<string, string> = {
    red: "bg-red-100 text-red-700",
    amber: "bg-amber-100 text-amber-800",
    sky: "bg-sky-100 text-sky-800",
    slate: "bg-slate-100 text-slate-700",
  };

  return (
    <div className="space-y-4">
      {/* ───── Header ───── */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-slate-500">{longDate(d.today)}</p>
        </div>
      </div>

      {/* ───── Quick actions ───── */}
      <nav aria-label="Quick actions" className="grid grid-cols-2 gap-2 sm:grid-cols-5 xl:grid-cols-10">
        {QUICK.map((a) => (
          <Link
            key={a.href}
            href={a.href}
            className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-3 text-center text-xs font-medium transition ${
              a.primary ? "border-sky-600 bg-sky-600 text-white hover:bg-sky-700" : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50"
            }`}
          >
            <span className="text-xl leading-none" aria-hidden>
              {a.icon}
            </span>
            {a.label}
          </Link>
        ))}
      </nav>

      {/* ───── KPIs ───── */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi
          label="Sales today"
          value={fmtMoney(d.salesToday)}
          sub={
            <>
              <Delta now={d.salesToday} before={d.salesYesterday} label="yesterday" />
              {d.invoicesToday > 0 && <span className="text-slate-400"> · {d.invoicesToday} bills</span>}
            </>
          }
          href="/reports/sales?period=today"
        />
        <Kpi
          label="Sales this month"
          value={fmtMoney(d.salesMonth)}
          sub={<Delta now={d.salesMonth} before={d.salesLastMtd} label="last month" />}
          href="/reports/sales?period=month"
        />
        <Kpi
          label="Profit this month"
          value={fmtMoney(d.marginMonth)}
          sub={<span className="text-slate-500">{marginPct.toFixed(1)}% of sales</span>}
          href="/reports/sales?period=month&sort=margin"
          tone={d.marginMonth < 0 ? "red" : undefined}
        />
        <Kpi
          label="Collected this month"
          value={fmtMoney(d.collectedMonth)}
          sub={<span className="text-slate-500">Today {fmtMoney(d.collectedToday)}</span>}
          href="/docs/receipt"
        />
        <Kpi
          label="Shops owe you"
          value={fmtMoney(d.receivable)}
          sub={overdueTotal > 0 ? <span className="font-medium text-red-700">{fmtMoney(overdueTotal)} overdue</span> : <span className="text-emerald-700">Nothing overdue</span>}
          href="/reports/aging"
        />
        <Kpi
          label="You owe suppliers"
          value={fmtMoney(d.payable)}
          sub={d.payableDue > 0 ? <span className="font-medium text-amber-700">{fmtMoney(d.payableDue)} due in 7 days</span> : <span className="text-slate-500">Nothing due this week</span>}
          href="/masters/suppliers?show=owe"
        />
      </div>

      {/* ───── Sales trend + to-do ───── */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Sales · last 30 days" href="/reports/sales?period=d30" className="lg:col-span-2">
          <div className="flex flex-wrap gap-x-6 gap-y-1 px-4 pt-3 text-sm">
            <span>
              <span className="text-slate-500">Sales </span>
              <b className="tabular-nums">{fmtMoney(sales30)}</b>
            </span>
            <span>
              <span className="text-slate-500">Collected </span>
              <b className="tabular-nums">{fmtMoney(coll30)}</b>
            </span>
            <span>
              <span className="text-slate-500">Avg / day </span>
              <b className="tabular-nums">Rs {rsShort(sales30 / 30)}</b>
            </span>
          </div>
          <div className="px-2 pb-2 pt-1">
            <SalesColumns data={d.daily} />
          </div>
        </Panel>

        <Panel title="Needs attention">
          {todo.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-emerald-700">All clear 👍</div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {todo.map((t) => (
                <li key={t.label}>
                  <Link href={t.href} className="flex items-center gap-3 px-4 py-2.5 text-sm hover:bg-slate-50">
                    <span className={`min-w-8 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums ${TONE[t.tone]}`}>{t.n}</span>
                    <span className="flex-1 text-slate-700">{t.label}</span>
                    <span className="text-slate-300">→</span>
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
          <div className="px-4 py-3">
            {agingTotal <= 0 ? (
              <div className="py-6 text-center text-sm text-slate-400">No one owes anything.</div>
            ) : (
              <>
                <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
                  {AGING.map((b) => {
                    const v = d.aging[b.k];
                    return v > 0 ? <div key={b.k} style={{ width: `${(v / agingTotal) * 100}%`, background: b.color }} title={`${b.label}: ${fmtMoney(v)}`} /> : null;
                  })}
                </div>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {AGING.map((b) => (
                    <li key={b.k}>
                      <Link className="flex items-center gap-2 hover:text-sky-700" href={`/reports/aging?bucket=${b.k === "notDue" ? "not_due" : b.k}`}>
                        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: b.color }} />
                        <span className="flex-1 text-slate-600">{b.label === "Not due" ? "Not due yet" : `${b.label} late`}</span>
                        <span className={`tabular-nums ${d.aging[b.k] > 0 ? "font-medium text-slate-900" : "text-slate-300"}`}>{fmtMoney(d.aging[b.k])}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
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
            <div className="px-4 py-8 text-center text-sm text-emerald-700">No overdue bills 👍</div>
          ) : (
            <table className="tbl">
              <tbody>
                {d.overdue.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50">
                    <td>
                      <Link className="font-medium text-slate-900 hover:text-sky-700 hover:underline" href={customerLedgerHref(o.customerId)}>
                        {o.customer}
                      </Link>
                      <Link className="block text-xs text-slate-500 hover:text-sky-700 hover:underline" href={docHref("sales_invoice", o.id)}>
                        {o.no}
                      </Link>
                    </td>
                    <td className="num whitespace-nowrap text-xs font-medium text-red-700">{o.days}d late</td>
                    <td className="num whitespace-nowrap font-medium">{fmtMoney(o.open)}</td>
                    <td className="w-0 whitespace-nowrap text-right">
                      <Link className="rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100" href={`/docs/receipt/new?customer=${o.customerId}`}>
                        Receive
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Reorder · running low" href="/reports/stock?show=low">
          {d.low.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-emerald-700">Stock is above reorder level 👍</div>
          ) : (
            <table className="tbl">
              <tbody>
                {d.low.map((l) => {
                  const pctLeft = Math.max(0, Math.min(100, (l.qty / l.reorder) * 100));
                  return (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td>
                        <div className="font-medium text-slate-900">{l.name}</div>
                        <div className="text-xs text-slate-400">{l.code}</div>
                      </td>
                      <td className="min-w-36">
                        <div className={`text-sm tabular-nums ${l.qty <= 0 ? "font-medium text-red-700" : "text-amber-700"}`}>
                          {l.qty <= 0 ? "Out of stock" : fmtQty(l.qty, l.ppc)}
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                            <div className={`h-full rounded-full ${l.qty <= 0 ? "bg-red-500" : "bg-amber-500"}`} style={{ width: `${pctLeft}%` }} />
                          </div>
                          <span className="text-xs text-slate-400">min {fmtQty(l.reorder, l.ppc)}</span>
                        </div>
                      </td>
                      <td className="w-0 whitespace-nowrap text-right">
                        <Link className="rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100" href="/docs/purchase_order/new">
                          Order
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  );
}
