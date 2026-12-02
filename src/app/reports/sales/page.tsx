import Link from "next/link";
import { connection } from "next/server";
import { ChartColumnIcon, PlusIcon, PrinterIcon, ReceiptTextIcon, TrendingDownIcon, TrendingUpIcon, UsersIcon } from "lucide-react";
import { AutoPrint } from "@/components/AutoPrint";
import { KpiGrid, ReportEmpty, ReportLink, ReportSection, ReportTable } from "@/components/ReportKit";
import { SalesFilterBar } from "@/components/SalesFilterBar";
import { Badge, CustomerLink, PageHeader, Pager, paginate, Summary, withParams } from "@/components/ui";
import { docHref, fmtMoney } from "@/lib/docs-meta";
import { salesBySalesperson, salesInvoicesReport, salesReportChoices, type SalesFilter } from "@/server/queries";
import { today } from "@/server/util";

type Row = Record<string, unknown>;
type Tone = "gray" | "blue" | "amber" | "green" | "red";
const BASE = "/reports/sales";
const n = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
/** "3,7" → ["3", "7"] (ids only). */
const idList = (v: string) => [...new Set(v.split(",").map((x) => x.trim()).filter((x) => /^\d+$/.test(x)))];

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
  if (!y || !m || !d) return x;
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

/** Quick views of the invoice list. */
const SHOW = {
  all: "All sales",
  undelivered: "Not delivered",
  unpaid: "Payment due",
  returns: "With returns",
  cancelled: "Cancelled",
} as const;
type Show = keyof typeof SHOW;
const SHOW_DOT: Record<Show, string> = { all: "bg-sky-500", undelivered: "bg-slate-400", unpaid: "bg-amber-500", returns: "bg-orange-500", cancelled: "bg-red-400" };

const isLive = (r: Row) => s(r.status) === "submitted";
const SHOW_IS: Record<Show, (r: Row) => boolean> = {
  all: () => true,
  undelivered: (r) => isLive(r) && !r.delivered,
  unpaid: (r) => isLive(r) && n(r.open) > 0.5,
  returns: (r) => n(r.returns) > 0,
  cancelled: (r) => s(r.status) === "cancelled",
};

/** Where the goods are: delivered, with the delivery man, or not sent yet. */
function deliveryState(r: Row): { label: string; tone: Tone; sub?: string } | null {
  if (!isLive(r)) return null;
  const man = s(r.del_man);
  if (r.delivered) {
    const sub = [s(r.delivered_on) ? fmtDate(s(r.delivered_on)) : "", man].filter(Boolean).join(" · ");
    return s(r.del_status) === "partial" ? { label: "Part delivered", tone: "amber", sub } : { label: "Delivered", tone: "green", sub };
  }
  switch (s(r.del_status)) {
    case "out":
      return { label: "Out for delivery", tone: "blue", sub: man };
    case "assigned":
      return { label: "Assigned", tone: "blue", sub: man };
    case "failed":
      return { label: "Delivery failed", tone: "red", sub: man };
    default:
      return { label: "Not delivered", tone: "gray" };
  }
}

/** Bill state: paid, part paid, unpaid, overdue or cancelled. */
function payState(r: Row, t: string): { label: string; tone: Tone } {
  if (!isLive(r)) return { label: "Cancelled", tone: "gray" };
  const open = n(r.open);
  if (open <= 0.5) return { label: "Paid", tone: "green" };
  if (s(r.due_date) && s(r.due_date) < t) return { label: "Overdue", tone: "red" };
  if (open < n(r.total) - n(r.returns) - 0.5) return { label: "Part paid", tone: "amber" };
  return { label: "Unpaid", tone: "amber" };
}

/** "↗ 12% vs previous period" */
function Trend({ now, before }: { now: number; before: number }) {
  if (!before && !now) return <span className="text-muted-foreground">No sales before either</span>;
  if (!before) return <span className="text-emerald-700">New: nothing in the previous period</span>;
  const pct = ((now - before) / Math.abs(before)) * 100;
  const up = pct >= 0;
  const Icon = up ? TrendingUpIcon : TrendingDownIcon;
  return (
    <span className={`inline-flex items-center gap-1 ${up ? "text-emerald-700" : "text-red-700"}`}>
      <Icon className="size-3.5 shrink-0" aria-hidden /> {Math.abs(pct).toFixed(0)}% vs previous ({fmtMoney(before)})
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
  const show = (one(sp.show) in SHOW ? one(sp.show) : "all") as Show;
  const customers = idList(one(sp.customer));
  const reps = idList(one(sp.rep));
  const printing = one(sp.print) === "1";
  const filter: SalesFilter = { customerIds: customers.map(Number), salespersonIds: reps.map(Number) };

  // Same number of days just before, for the comparison.
  const len = daysBetween(from, to);
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(len - 1));
  const [rowsRaw, prev, invoices, choices] = await Promise.all([
    salesBySalesperson(from, to, filter),
    salesBySalesperson(prevFrom, prevTo, filter),
    salesInvoicesReport(from, to, filter),
    salesReportChoices(),
  ]);
  const names = (list: { id: number; name: string }[], ids: string[]) =>
    ids
      .map((id) => list.find((x) => String(x.id) === id)?.name)
      .filter(Boolean)
      .join(", ");
  const custName = names(choices.customers, customers);
  const repName = names(choices.salespersons, reps);

  // ───── by salesperson ─────
  const rows = [...rowsRaw].sort(SORTS[sort].cmp);
  const all = <T,>(list: T[]) => ({ rows: list, page: 1, pages: 1, total: list.length, size: Math.max(1, list.length) });
  const pg = printing ? all(rows) : paginate(rows, sp.page);
  const prevBy = new Map(prev.map((r) => [s(r.salesperson_id), n(r.sales)]));

  const sum = (list: Row[], k: string) => list.reduce((x, r) => x + n(r[k]), 0);
  const sales = sum(rows, "sales");
  const margin = sum(rows, "margin");
  const returns = sum(rows, "returns");
  const collected = sum(rows, "collected");
  const invoiceCount = sum(rows, "invoices");

  // ───── each sale ─────
  const invShown = invoices.filter(SHOW_IS[show]);
  const ip = printing ? all(invShown) : paginate(invShown, sp.ipage);
  const invTotals = invShown.filter(isLive).reduce<{ total: number; returns: number; open: number }>(
    (a, r) => ({ total: a.total + n(r.total), returns: a.returns + n(r.returns), open: a.open + Math.max(0, n(r.open)) }),
    { total: 0, returns: 0, open: 0 },
  );
  const notDelivered = invoices.filter(SHOW_IS.undelivered).length;

  const cur = {
    period: period || undefined,
    from: period ? undefined : customFrom || undefined,
    to: period ? undefined : customTo || undefined,
    sort: sort === "sales" ? "" : sort,
    customer: customers.join(",") || undefined,
    rep: reps.join(",") || undefined,
    show: show === "all" ? undefined : show,
  };
  const href = (patch: Record<string, string | number | null>) => withParams(BASE, cur, patch);

  const canReset = active !== "month" || sort !== "sales" || customers.length > 0 || reps.length > 0;
  const rangeText = `${fmtDate(from)}${from !== to ? ` – ${fmtDate(to)}` : ""} · ${len} day${len === 1 ? "" : "s"}`;
  const filterText = [custName && `Customers: ${custName}`, repName && `Salespeople: ${repName}`].filter(Boolean).join(" · ");
  const fullText = filterText ? `${rangeText} · ${filterText}` : rangeText;
  const printHref = href({ print: 1, page: null, ipage: null });
  const printTodayHref = withParams(BASE, { period: "today", customer: cur.customer, rep: cur.rep, print: "1" });

  return (
    <>
      {printing && <AutoPrint />}
      <PageHeader
        title="Sales Report"
        subtitle="Every sale with its shop, order, delivery, returns and payment, plus totals by salesperson."
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <Link className="btn" href={printTodayHref} title="Today's sales, ready to print">
              <PrinterIcon /> Print today&apos;s report
            </Link>
            <Link className="btn" href={printHref} title="Print this report with all rows">
              <PrinterIcon /> Print
            </Link>
            <Link className="btn-primary" href="/docs/sales_order/new">
              <PlusIcon /> New sales order
            </Link>
          </div>
        }
      />

      {/* ───── Status tabs ───── */}
      <nav aria-label="Show" className="no-print mb-3 flex gap-1 overflow-x-auto rounded-2xl border bg-card p-1.5 shadow-xs [scrollbar-width:thin]">
        {(Object.keys(SHOW) as Show[]).map((k) => {
          const on = show === k;
          const count = invoices.filter(SHOW_IS[k]).length;
          return (
            <Link
              key={k}
              href={href({ show: k === "all" ? null : k, ipage: null })}
              scroll={false}
              aria-current={on ? "page" : undefined}
              className={`group inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-all duration-200 ${
                on ? "bg-slate-900 text-white shadow-md" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <span className={`size-2 rounded-full ${SHOW_DOT[k]} ${on ? "ring-2 ring-white/30" : ""}`} aria-hidden />
              {SHOW[k]}
              <span
                className={`min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs tabular-nums transition-colors ${
                  on ? "bg-white/15 text-white" : "bg-muted text-muted-foreground group-hover:bg-background"
                }`}
              >
                {count}
              </span>
            </Link>
          );
        })}
      </nav>

      {/* ───── Filters ───── */}
      <SalesFilterBar
        base={BASE}
        presets={Object.entries(P).map(([key, x]) => ({ key, label: x.label, from: x.from, to: x.to }))}
        period={active === "custom" ? "" : active}
        from={from}
        to={to}
        customers={customers}
        reps={reps}
        customerOptions={choices.customers.map((c) => ({ value: String(c.id), label: c.name }))}
        repOptions={choices.salespersons.map((x) => ({ value: String(x.id), label: x.name }))}
        sort={sort}
        sorts={Object.entries(SORTS).map(([value, x]) => ({ value, label: x.label }))}
        keep={{ show: cur.show }}
        summary={rangeText}
        canReset={canReset}
      />

      {/* ───── Totals ───── */}
      <KpiGrid>
        <Summary
          label="Sales"
          value={fmtMoney(sales)}
          hint={
            <>
              <Trend now={sales} before={sum(prev, "sales")} />
              {notDelivered > 0 && <div className="text-amber-700">{notDelivered} not delivered yet</div>}
            </>
          }
        />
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
          hint={sales ? `${((returns / sales) * 100).toFixed(1)}% of sales · ${invoiceCount} invoices` : `${invoiceCount} invoices`}
          tone={sales && returns / sales > 0.05 ? "amber" : undefined}
        />
      </KpiGrid>

      {/* ───── Each sale ───── */}
      <ReportSection
        title={`${SHOW[show]} (${invShown.length} ${invShown.length === 1 ? "invoice" : "invoices"})`}
        icon={ReceiptTextIcon}
        description={fullText}
        note={
          <>
            <b>Balance</b> = what the shop still owes on that bill. <b>Returns</b> = goods sent back against that bill (on any date).
          </>
        }
      >
        {invShown.length === 0 ? (
          <ReportEmpty icon={ReceiptTextIcon} title={invoices.length ? "No sales match this view." : "No sales in this period."}>
            {invoices.length ? (
              <ReportLink href={href({ show: null })}>Show all</ReportLink>
            ) : (
              <ReportLink href={href({ period: "month", from: null, to: null })}>Try this month</ReportLink>
            )}
          </ReportEmpty>
        ) : (
          <ReportTable className="[&_table]:min-w-[1250px]">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Customer</th>
                <th>Salesperson</th>
                <th>Order</th>
                <th className="num">Items</th>
                <th>Delivery</th>
                <th className="num">Amount</th>
                <th className="num">Returns</th>
                <th className="num">Balance</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {ip.rows.map((r) => {
                const cancelled = !isLive(r);
                const d = deliveryState(r);
                const pay = payState(r, t);
                const profit = n(r.total) - n(r.cost);
                return (
                  <tr key={s(r.id)} className={cancelled ? "text-muted-foreground" : ""}>
                    <td className="whitespace-nowrap">
                      <Link className="font-medium text-sky-700 underline-offset-4 hover:underline" href={docHref("sales_invoice", s(r.id))}>
                        {s(r.no)}
                      </Link>
                      <div className="text-xs text-muted-foreground">{fmtDate(s(r.date))}</div>
                    </td>
                    <td className="min-w-44">
                      <CustomerLink id={s(r.customer_id)} name={s(r.customer)} />
                    </td>
                    <td className="whitespace-nowrap">
                      {r.salesperson_id ? (
                        <Link className="text-foreground underline-offset-4 hover:underline" href={href({ rep: s(r.salesperson_id), ipage: null })} title="Show only their sales">
                          {s(r.salesperson)}
                        </Link>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap">
                      {r.so_id ? (
                        <>
                          <Link className="text-sky-700 underline-offset-4 hover:underline" href={docHref("sales_order", s(r.so_id))}>
                            {s(r.so_no)}
                          </Link>
                          <div className="text-xs text-muted-foreground">{fmtDate(s(r.so_date))}</div>
                        </>
                      ) : (
                        <span className="text-xs text-muted-foreground">Direct sale</span>
                      )}
                    </td>
                    <td className="num whitespace-nowrap">
                      <div className="font-medium">
                        {n(r.inv_items)} item{n(r.inv_items) === 1 ? "" : "s"}
                      </div>
                      <div className="text-xs text-muted-foreground">{n(r.inv_pcs)} pcs</div>
                      {r.so_id && (n(r.so_items) !== n(r.inv_items) || n(r.so_pcs) !== n(r.inv_pcs)) ? (
                        <div className="text-xs text-amber-700" title="What the sales order asked for">
                          order: {n(r.so_items)} item{n(r.so_items) === 1 ? "" : "s"} · {n(r.so_pcs)} pcs
                        </div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap">
                      {d ? (
                        <>
                          <Badge label={d.label} tone={d.tone} />
                          {d.sub && <div className="mt-0.5 text-xs text-muted-foreground">{d.sub}</div>}
                        </>
                      ) : (
                        <span className="text-muted-foreground/50">—</span>
                      )}
                    </td>
                    <td className="num whitespace-nowrap">
                      <div className={cancelled ? "line-through" : "font-semibold"}>{fmtMoney(n(r.total))}</div>
                      {!cancelled && <div className={`text-xs ${profit < 0 ? "text-red-700" : "text-muted-foreground"}`}>profit {fmtMoney(profit)}</div>}
                    </td>
                    <td className={`num whitespace-nowrap ${n(r.returns) > 0 ? "text-amber-700" : "text-muted-foreground/50"}`}>
                      {n(r.returns) ? (
                        <>
                          <div>{fmtMoney(n(r.returns))}</div>
                          <div className="text-xs">
                            {n(r.return_count)} return{n(r.return_count) === 1 ? "" : "s"}
                          </div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="num whitespace-nowrap">
                      {!cancelled && n(r.open) > 0.5 ? (
                        <>
                          <div className="font-medium">{fmtMoney(n(r.open))}</div>
                          {s(r.due_date) && <div className={`text-xs ${s(r.due_date) < t ? "text-red-700" : "text-muted-foreground"}`}>due {fmtDate(s(r.due_date))}</div>}
                        </>
                      ) : (
                        <span className="text-muted-foreground/50">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap">
                      <Badge label={pay.label} tone={pay.tone} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={4}>Total{invShown.some((r) => !isLive(r)) ? " (cancelled not counted)" : ""}</td>
                <td className="num whitespace-nowrap">{invShown.filter(isLive).reduce((x, r) => x + n(r.inv_pcs), 0)} pcs</td>
                <td />
                <td className="num whitespace-nowrap">{fmtMoney(invTotals.total)}</td>
                <td className="num whitespace-nowrap">{fmtMoney(invTotals.returns)}</td>
                <td className="num whitespace-nowrap">{fmtMoney(invTotals.open)}</td>
                <td />
              </tr>
            </tfoot>
          </ReportTable>
        )}
        {!printing && <Pager page={ip.page} pages={ip.pages} total={ip.total} size={ip.size} href={(p) => href({ ipage: p })} />}
      </ReportSection>

      {/* ───── By salesperson ───── */}
      <ReportSection
        title="By salesperson"
        icon={UsersIcon}
        description={fullText}
        note={
          <>
            <b>Profit</b> = sales − stock cost. <b>Collected</b> = payments received in the period (any bill, also older ones). The arrows compare with the {len} day
            {len === 1 ? "" : "s"} just before ({fmtDate(prevFrom)}
            {prevFrom !== prevTo ? ` – ${fmtDate(prevTo)}` : ""}).
          </>
        }
      >
        {rows.length === 0 ? (
          <ReportEmpty icon={ChartColumnIcon} title="No sales in this period.">
            <ReportLink href={href({ period: "year", from: null, to: null })}>Try this year</ReportLink>
          </ReportEmpty>
        ) : (
          <ReportTable>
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
                  <tr key={id || "none"}>
                    <td className="min-w-44">
                      {id ? (
                        <Link className="font-medium text-sky-700 underline-offset-4 hover:underline" href={href({ rep: id, page: null, ipage: null })} title="Show only their sales">
                          {s(r.salesperson)}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">No salesperson</span>
                      )}
                      <div className="text-xs">
                        <Trend now={n(r.sales)} before={prevBy.get(id) ?? 0} />
                      </div>
                    </td>
                    <td className="num whitespace-nowrap">
                      <div className="font-semibold">{fmtMoney(n(r.sales))}</div>
                      <div className="ml-auto mt-1 flex h-1.5 w-28 overflow-hidden rounded-full bg-muted" title={`${share.toFixed(0)}% of all sales`}>
                        <div className="h-full bg-sky-500" style={{ width: `${share}%` }} />
                      </div>
                      <div className="text-xs text-muted-foreground">{share.toFixed(0)}% of total</div>
                    </td>
                    <td className="num whitespace-nowrap">
                      <div className={n(r.margin) < 0 ? "text-red-700" : ""}>{fmtMoney(n(r.margin))}</div>
                      <div className={`text-xs ${mPct < 3 ? "text-amber-700" : "text-emerald-700"}`}>{mPct.toFixed(1)}%</div>
                    </td>
                    <td className="num whitespace-nowrap">
                      {n(r.invoices)} · {n(r.shops)}
                    </td>
                    <td className="num whitespace-nowrap">{n(r.invoices) ? fmtMoney(n(r.sales) / n(r.invoices)) : "—"}</td>
                    <td className={`num whitespace-nowrap ${n(r.returns) > 0 ? "text-amber-700" : "text-muted-foreground/50"}`}>{n(r.returns) ? fmtMoney(n(r.returns)) : "—"}</td>
                    <td className="num whitespace-nowrap">
                      <div>{fmtMoney(n(r.collected))}</div>
                      {n(r.sales) > 0 && <div className="text-xs text-muted-foreground">{Math.round((n(r.collected) / n(r.sales)) * 100)}% of sales</div>}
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
                <td className="num">{invoiceCount}</td>
                <td className="num whitespace-nowrap">{invoiceCount ? fmtMoney(sales / invoiceCount) : "—"}</td>
                <td className="num whitespace-nowrap">{fmtMoney(returns)}</td>
                <td className="num whitespace-nowrap">{fmtMoney(collected)}</td>
              </tr>
            </tfoot>
          </ReportTable>
        )}
        {!printing && <Pager page={pg.page} pages={pg.pages} total={pg.total} size={pg.size} href={(p) => href({ page: p })} />}
      </ReportSection>
    </>
  );
}
