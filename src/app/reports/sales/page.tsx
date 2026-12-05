import Link from "next/link";
import { connection } from "next/server";
import { PrinterIcon, ReceiptTextIcon } from "lucide-react";
import { AutoPrint } from "@/components/AutoPrint";
import { KpiGrid, ReportEmpty, ReportLink, ReportSection, ReportTable } from "@/components/ReportKit";
import { MultiSelect } from "@/components/MultiSelect";
import { PeriodFilterBar } from "@/components/PeriodFilterBar";
import { Badge, CustomerLink, PageHeader, Pager, paginate, Summary, withParams } from "@/components/ui";
import { docHref, fmtMoney } from "@/lib/docs-meta";
import { salesInvoicesReport, salesReportChoices, type SalesFilter } from "@/server/queries";
import { fmtDay, periodParams, periodPresets, periodText, resolvePeriod } from "@/lib/period";
import { today } from "@/server/util";

/*
 * Daily sales close: every bill in the period with its shop, salesperson, order, items, delivery and payment.
 * Filter by period, customers, salespeople and status; print what is shown.
 */

type Row = Record<string, unknown>;
type Tone = "gray" | "blue" | "amber" | "green" | "red";
const BASE = "/reports/sales";
const n = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
/** "3,7" → ["3", "7"] (ids only). */
const idList = (v: string) => [...new Set(v.split(",").map((x) => x.trim()).filter((x) => /^\d+$/.test(x)))];

// ───── status filter ─────
const isLive = (r: Row) => s(r.status) === "submitted";
const STATUS = {
  all: { label: "All bills", match: () => true },
  due: { label: "Payment due", match: (r: Row) => isLive(r) && n(r.open) > 0.5 },
  paid: { label: "Paid", match: (r: Row) => isLive(r) && n(r.open) <= 0.5 },
  undelivered: { label: "Not delivered", match: (r: Row) => isLive(r) && !r.delivered },
  returns: { label: "With returns", match: (r: Row) => n(r.returns) > 0 },
  cancelled: { label: "Cancelled", match: (r: Row) => !isLive(r) },
} as const;
type Status = keyof typeof STATUS;

/** Where the goods are. */
function delivery(r: Row): { label: string; tone: Tone; sub?: string } | null {
  if (!isLive(r)) return null;
  const man = s(r.del_man);
  if (r.delivered) return { label: s(r.del_status) === "partial" ? "Part delivered" : "Delivered", tone: s(r.del_status) === "partial" ? "amber" : "green", sub: man };
  if (s(r.del_status) === "out") return { label: "On the way", tone: "blue", sub: man };
  if (s(r.del_status) === "assigned") return { label: "Assigned", tone: "blue", sub: man };
  if (s(r.del_status) === "failed") return { label: "Not delivered", tone: "red", sub: man };
  return { label: "Not delivered", tone: "gray" };
}

/** Bill money state. */
function payment(r: Row, t: string): { label: string; tone: Tone } {
  if (!isLive(r)) return { label: "Cancelled", tone: "gray" };
  const open = n(r.open);
  if (open <= 0.5) return { label: "Paid", tone: "green" };
  if (s(r.due_date) && s(r.due_date) < t) return { label: "Overdue", tone: "red" };
  if (open < n(r.total) - n(r.returns) - 0.5) return { label: "Part paid", tone: "amber" };
  return { label: "Unpaid", tone: "amber" };
}

export default async function SalesReport({ searchParams }: PageProps<"/reports/sales">) {
  await connection();
  const sp = await searchParams;
  const t = today();
  const range = resolvePeriod(sp, t);
  const { from, to } = range;
  const status = (one(sp.show) in STATUS ? one(sp.show) : "all") as Status;
  const customers = idList(one(sp.customer));
  const reps = idList(one(sp.rep));
  const printing = one(sp.print) === "1";
  const filter: SalesFilter = { customerIds: customers.map(Number), salespersonIds: reps.map(Number) };

  const [bills, choices] = await Promise.all([salesInvoicesReport(from, to, filter), salesReportChoices()]);

  const shown = bills.filter(STATUS[status].match);
  const page = printing ? { rows: shown, page: 1, pages: 1, total: shown.length, size: Math.max(1, shown.length) } : paginate(shown, sp.page);

  // Cards: live bills of the period (customer / salesperson filters apply, status does not).
  const live = bills.filter(isLive);
  const sales = live.reduce((x, r) => x + n(r.total), 0);
  const returns = live.reduce((x, r) => x + n(r.returns), 0);
  const due = live.reduce((x, r) => x + Math.max(0, n(r.open)), 0);
  const collected = Math.max(0, sales - returns - due);
  const profit = live.reduce((x, r) => x + n(r.total) - n(r.cost), 0);
  const totals = shown.filter(isLive).reduce<{ total: number; due: number; pcs: number }>(
    (a, r) => ({ total: a.total + n(r.total), due: a.due + Math.max(0, n(r.open)), pcs: a.pcs + n(r.inv_pcs) }),
    { total: 0, due: 0, pcs: 0 },
  );

  const cur = {
    ...periodParams(range),
    customer: customers.join(",") || undefined,
    rep: reps.join(",") || undefined,
    show: status === "all" ? undefined : status,
  };
  const href = (patch: Record<string, string | number | null>) => withParams(BASE, cur, patch);
  const names = (list: { id: number; name: string }[], ids: string[]) =>
    ids
      .map((id) => list.find((x) => String(x.id) === id)?.name)
      .filter(Boolean)
      .join(", ");
  const rangeText = periodText(range);
  const printLine = [rangeText, names(choices.customers, customers), names(choices.salespersons, reps), status !== "all" ? STATUS[status].label : ""]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      {printing && <AutoPrint />}
      <PageHeader
        title="Sales Report"
        subtitle={`${rangeText} · ${live.length} bill${live.length === 1 ? "" : "s"}`}
        actions={
          <Link className="btn no-print" href={href({ print: 1, page: null })}>
            <PrinterIcon /> Print
          </Link>
        }
      />
      <p className="mb-3 hidden text-sm print:block">
        <b>Sales report</b> · {printLine}
      </p>

      <PeriodFilterBar
        action={BASE}
        presets={periodPresets(t)}
        value={range}
        resetHref={range.period !== "today" || status !== "all" || customers.length > 0 || reps.length > 0 ? BASE : null}
      >
        <MultiSelect key={`c-${customers.join(",")}`} name="customer" options={choices.customers.map((c) => ({ value: String(c.id), label: c.name }))} defaultValue={customers} allLabel="All customers" />
        <MultiSelect key={`r-${reps.join(",")}`} name="rep" options={choices.salespersons.map((x) => ({ value: String(x.id), label: x.name }))} defaultValue={reps} allLabel="All salespeople" />
        <select key={`s-${status}`} name="show" defaultValue={status === "all" ? "" : status} className="input" aria-label="Status">
          {(Object.keys(STATUS) as Status[]).map((k) => (
            <option key={k} value={k === "all" ? "" : k}>
              {STATUS[k].label} ({bills.filter(STATUS[k].match).length})
            </option>
          ))}
        </select>
      </PeriodFilterBar>

      <KpiGrid>
        <Summary label="Sales" value={fmtMoney(sales)} hint={returns ? `${fmtMoney(returns)} returned` : `${live.length} bills`} />
        <Summary label="Collected" value={fmtMoney(collected)} hint="Paid against these bills" tone={collected > 0 ? "green" : undefined} />
        <Summary label="Still due" value={fmtMoney(due)} hint="Shops owe on these bills" tone={due > 0 ? "amber" : undefined} href={href({ show: "due", page: null })} active={status === "due"} />
        <Summary label="Profit" value={fmtMoney(profit)} hint={sales ? `${((profit / sales) * 100).toFixed(1)}% of sales` : "—"} tone={profit < 0 ? "red" : undefined} />
      </KpiGrid>

      <ReportSection>
        {shown.length === 0 ? (
          <ReportEmpty icon={ReceiptTextIcon} title={bills.length ? "No bills match this filter." : `No sales ${from === to && from === t ? "today" : "in this period"}.`}>
            {bills.length ? <ReportLink href={href({ show: null })}>Show all bills</ReportLink> : <ReportLink href={href({ period: "month", from: null, to: null })}>See this month</ReportLink>}
          </ReportEmpty>
        ) : (
          <ReportTable className="[&_table]:min-w-[1000px]">
            <thead>
              <tr>
                <th>Bill</th>
                <th>Customer</th>
                <th>Salesperson</th>
                <th className="num">Items</th>
                <th>Delivery</th>
                <th className="num">Amount</th>
                <th className="num">Due</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map((r) => {
                const d = delivery(r);
                const pay = payment(r, t);
                const cancelled = !isLive(r);
                return (
                  <tr key={s(r.id)} className={cancelled ? "text-muted-foreground" : ""}>
                    <td className="whitespace-nowrap">
                      <Link className="font-medium text-sky-700 underline-offset-4 hover:underline" href={docHref("sales_invoice", s(r.id))}>
                        {s(r.no)}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {from === to ? "" : `${fmtDay(s(r.date))} · `}
                        {r.so_id ? (
                          <Link className="hover:underline" href={docHref("sales_order", s(r.so_id))}>
                            {s(r.so_no)}
                          </Link>
                        ) : (
                          "Direct sale"
                        )}
                      </div>
                    </td>
                    <td className="min-w-40">
                      <CustomerLink id={s(r.customer_id)} name={s(r.customer)} />
                    </td>
                    <td className="whitespace-nowrap">{s(r.salesperson) || <span className="text-muted-foreground/50">—</span>}</td>
                    <td className="num whitespace-nowrap">
                      {n(r.inv_items)} item{n(r.inv_items) === 1 ? "" : "s"}
                      <div className="text-xs text-muted-foreground">{n(r.inv_pcs)} pcs</div>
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
                      {n(r.returns) > 0 && <div className="text-xs text-amber-700">{fmtMoney(n(r.returns))} returned</div>}
                    </td>
                    <td className="num whitespace-nowrap">
                      {!cancelled && n(r.open) > 0.5 ? <span className="font-medium">{fmtMoney(n(r.open))}</span> : <span className="text-muted-foreground/50">—</span>}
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
                <td colSpan={3}>Total · {shown.filter(isLive).length} bills</td>
                <td className="num whitespace-nowrap">{totals.pcs} pcs</td>
                <td />
                <td className="num whitespace-nowrap">{fmtMoney(totals.total)}</td>
                <td className="num whitespace-nowrap">{fmtMoney(totals.due)}</td>
                <td />
              </tr>
            </tfoot>
          </ReportTable>
        )}
        {!printing && <Pager page={page.page} pages={page.pages} total={page.total} size={page.size} href={(p) => href({ page: p })} />}
      </ReportSection>
    </>
  );
}
