import Link from "next/link";
import { connection } from "next/server";
import { Card, Empty, PageHeader, Pager, paginate, Summary, withParams } from "@/components/ui";
import { fmtMoney } from "@/lib/docs-meta";
import { salesBySalesperson } from "@/server/queries";
import { today } from "@/server/util";

type Row = Record<string, unknown>;
const BASE = "/reports/sales";
const n = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

// ───── date helpers (ISO strings, no time zones) ─────
const toD = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (x: string, k: number) => {
  const d = toD(x);
  d.setUTCDate(d.getUTCDate() + k);
  return iso(d);
};
const daysBetween = (a: string, b: string) => Math.round((toD(b).getTime() - toD(a).getTime()) / 86400000) + 1;
function fmtDate(x: string) {
  const [y, m, d] = x.split("-").map(Number);
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}

function presets(t: string) {
  const monthStart = `${t.slice(0, 8)}01`;
  const lastMonthEnd = addDays(monthStart, -1);
  return {
    today: { label: "Today", from: t, to: t },
    yesterday: { label: "Yesterday", from: addDays(t, -1), to: addDays(t, -1) },
    week: { label: "Last 7 days", from: addDays(t, -6), to: t },
    month: { label: "This month", from: monthStart, to: t },
    lastmonth: { label: "Last month", from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
    d30: { label: "Last 30 days", from: addDays(t, -29), to: t },
    year: { label: "This year", from: `${t.slice(0, 4)}-01-01`, to: t },
  } as const;
}

const SORTS = {
  sales: { label: "Sales (highest)", cmp: (a: Row, b: Row) => n(b.sales) - n(a.sales) },
  margin: { label: "Margin (highest)", cmp: (a: Row, b: Row) => n(b.margin) - n(a.margin) },
  collected: { label: "Collected (highest)", cmp: (a: Row, b: Row) => n(b.collected) - n(a.collected) },
  returns: { label: "Returns (highest)", cmp: (a: Row, b: Row) => n(b.returns) - n(a.returns) },
  name: { label: "Name (A–Z)", cmp: (a: Row, b: Row) => s(a.salesperson).localeCompare(s(b.salesperson)) },
} as const;

/** "▲ 12% vs previous period" */
function Trend({ now, before }: { now: number; before: number }) {
  if (!before && !now) return <span className="text-slate-400">No sales before either</span>;
  if (!before) return <span className="text-emerald-700">New: nothing in the previous period</span>;
  const pct = ((now - before) / Math.abs(before)) * 100;
  const up = pct >= 0;
  return (
    <span className={up ? "text-emerald-700" : "text-red-700"}>
      {up ? "▲" : "▼"} {Math.abs(pct).toFixed(0)}% vs previous ({fmtMoney(before)})
    </span>
  );
}

export default async function SalesReport({ searchParams }: PageProps<"/reports/sales">) {
  await connection();
  const sp = await searchParams;
  const t = today();
  const P = presets(t);
  const period = one(sp.period) in P ? (one(sp.period) as keyof typeof P) : "";
  const customFrom = isDate(one(sp.from)) ? one(sp.from) : "";
  const customTo = isDate(one(sp.to)) ? one(sp.to) : "";
  // Preset wins; else custom dates; else this month.
  const range = period ? P[period] : customFrom || customTo ? { from: customFrom || customTo, to: customTo || t } : P.month;
  const [from, to] = range.from <= range.to ? [range.from, range.to] : [range.to, range.from];
  const active = period || (customFrom || customTo ? "custom" : "month");
  const sort = (one(sp.sort) in SORTS ? one(sp.sort) : "sales") as keyof typeof SORTS;

  // Same number of days just before, for the comparison.
  const len = daysBetween(from, to);
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(len - 1));
  const [rowsRaw, prev] = await Promise.all([salesBySalesperson(from, to), salesBySalesperson(prevFrom, prevTo)]);
  const rows = [...rowsRaw].sort(SORTS[sort].cmp);
  const pg = paginate(rows, sp.page);
  const prevBy = new Map(prev.map((r) => [s(r.salesperson_id), n(r.sales)]));

  const sum = (list: Row[], k: string) => list.reduce((x, r) => x + n(r[k]), 0);
  const sales = sum(rows, "sales");
  const margin = sum(rows, "margin");
  const returns = sum(rows, "returns");
  const collected = sum(rows, "collected");
  const invoices = sum(rows, "invoices");
  const cur = { period: period || undefined, from: period ? undefined : customFrom || undefined, to: period ? undefined : customTo || undefined, sort: sort === "sales" ? "" : sort };
  const href = (patch: Record<string, string | number | null>) => withParams(BASE, cur, patch);

  return (
    <>
      <PageHeader
        title="Sales by Salesperson"
        subtitle="Sales, profit, returns and cash collected by each salesperson for the period you pick."
        actions={
          <Link className="btn-primary" href="/docs/sales_invoice/new">
            + New invoice
          </Link>
        }
      />

      {/* ───── Period picker ───── */}
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-3 py-2.5 text-xs">
          <span className="mr-1 text-slate-500">Period:</span>
          {Object.entries(P).map(([k, p]) => (
            <Link
              key={k}
              href={withParams(BASE, { period: k, sort: cur.sort })}
              scroll={false}
              className={`rounded-full px-2.5 py-1 font-medium ${active === k ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {p.label}
            </Link>
          ))}
        </div>
        <form method="get" action={BASE} className="flex flex-wrap items-end gap-3 px-3 py-2.5 text-sm">
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">From</span>
            <input type="date" name="from" defaultValue={from} className="input py-1.5" />
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">To</span>
            <input type="date" name="to" defaultValue={to} className="input py-1.5" />
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Sort by</span>
            <select name="sort" defaultValue={sort} className="input py-1.5">
              {Object.entries(SORTS).map(([k, x]) => (
                <option key={k} value={k}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
          <button className="btn" type="submit">
            Show
          </button>
          <span className="pb-2 text-xs text-slate-500">
            {fmtDate(from)}
            {from !== to ? ` – ${fmtDate(to)}` : ""} · {len} day{len === 1 ? "" : "s"}
          </span>
        </form>
      </Card>

      {/* ───── Totals ───── */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="Sales" value={fmtMoney(sales)} hint={<Trend now={sales} before={sum(prev, "sales")} />} />
        <Summary
          label="Profit (margin)"
          value={fmtMoney(margin)}
          hint={sales ? `${((margin / sales) * 100).toFixed(1)}% of sales` : "—"}
          tone={margin < 0 ? "red" : margin > 0 ? "green" : undefined}
        />
        <Summary label="Cash collected" value={fmtMoney(collected)} hint={sales ? `${Math.round((collected / sales) * 100)}% of sales` : "Receipts in this period"} />
        <Summary
          label="Returns"
          value={fmtMoney(returns)}
          hint={sales ? `${((returns / sales) * 100).toFixed(1)}% of sales · ${invoices} invoices` : `${invoices} invoices`}
          tone={sales && returns / sales > 0.05 ? "amber" : undefined}
        />
      </div>

      <Card>
        {rows.length === 0 ? (
          <Empty>
            No sales in this period.{" "}
            <Link className="text-sky-700 hover:underline" href={href({ period: "year", from: null, to: null })}>
              Try this year
            </Link>
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Salesperson</th>
                  <th className="num">Sales</th>
                  <th className="num">Profit</th>
                  <th className="num">Invoices · Shops</th>
                  <th className="num">Avg bill</th>
                  <th className="num">Returns</th>
                  <th className="num">Collected</th>
                </tr>
              </thead>
              <tbody>
                {pg.rows.map((r) => {
                  const id = s(r.salesperson_id);
                  const share = sales ? (n(r.sales) / sales) * 100 : 0;
                  const mPct = n(r.sales) ? (n(r.margin) / n(r.sales)) * 100 : 0;
                  return (
                    <tr key={id || "none"} className="hover:bg-slate-50">
                      <td className="min-w-44">
                        {id ? (
                          <Link className="font-medium text-sky-700 hover:underline" href={`/masters/customers?rep=${id}`} title="Their shops">
                            {s(r.salesperson)}
                          </Link>
                        ) : (
                          <span className="text-slate-500">No salesperson</span>
                        )}
                        <div className="text-xs">
                          <Trend now={n(r.sales)} before={prevBy.get(id) ?? 0} />
                        </div>
                      </td>
                      <td className="num whitespace-nowrap">
                        <div className="font-semibold">{fmtMoney(n(r.sales))}</div>
                        <div className="ml-auto mt-1 flex h-1.5 w-28 overflow-hidden rounded-full bg-slate-100" title={`${share.toFixed(0)}% of all sales`}>
                          <div className="h-full bg-sky-500" style={{ width: `${share}%` }} />
                        </div>
                        <div className="text-xs text-slate-500">{share.toFixed(0)}% of total</div>
                      </td>
                      <td className="num whitespace-nowrap">
                        <div className={n(r.margin) < 0 ? "text-red-700" : ""}>{fmtMoney(n(r.margin))}</div>
                        <div className={`text-xs ${mPct < 3 ? "text-amber-700" : "text-emerald-700"}`}>{mPct.toFixed(1)}%</div>
                      </td>
                      <td className="num whitespace-nowrap">
                        {n(r.invoices)} · {n(r.shops)}
                      </td>
                      <td className="num whitespace-nowrap">{n(r.invoices) ? fmtMoney(n(r.sales) / n(r.invoices)) : "—"}</td>
                      <td className={`num whitespace-nowrap ${n(r.returns) > 0 ? "text-amber-700" : "text-slate-300"}`}>{n(r.returns) ? fmtMoney(n(r.returns)) : "—"}</td>
                      <td className="num whitespace-nowrap">
                        <div>{fmtMoney(n(r.collected))}</div>
                        {n(r.sales) > 0 && <div className="text-xs text-slate-500">{Math.round((n(r.collected) / n(r.sales)) * 100)}% of sales</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <td>Total</td>
                  <td className="num whitespace-nowrap">{fmtMoney(sales)}</td>
                  <td className="num whitespace-nowrap">{fmtMoney(margin)}</td>
                  <td className="num">{invoices}</td>
                  <td className="num whitespace-nowrap">{invoices ? fmtMoney(sales / invoices) : "—"}</td>
                  <td className="num whitespace-nowrap">{fmtMoney(returns)}</td>
                  <td className="num whitespace-nowrap">{fmtMoney(collected)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <Pager page={pg.page} pages={pg.pages} total={pg.total} size={pg.size} href={(p) => href({ page: p })} />
        <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
          <b>Profit</b> = sales − stock cost. <b>Collected</b> = payments received in the period (any bill, also older ones). The ▲▼ compares with the {len} day
          {len === 1 ? "" : "s"} just before ({fmtDate(prevFrom)}
          {prevFrom !== prevTo ? ` – ${fmtDate(prevTo)}` : ""}).
        </p>
      </Card>
    </>
  );
}
