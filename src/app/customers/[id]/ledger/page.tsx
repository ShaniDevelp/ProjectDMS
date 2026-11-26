import { BanknoteIcon, BookOpenIcon, ClockIcon, CreditCardIcon, FileTextIcon, ReceiptTextIcon, StoreIcon, ThumbsUpIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CardHeading, EmptyState, NextActionLink } from "@/components/DmsListKit";
import { PrintButton } from "@/components/PrintButton";
import { Badge, Card, Money, PAGE_SIZE, PageHeader, Pager, paginate, Summary, withParams } from "@/components/ui";
import { docHref, fmtMoney, isDocKind } from "@/lib/docs-meta";
import { customerLedger } from "@/server/queries";

const TYPE: Record<string, { label: string; tone: "blue" | "green" | "amber" | "gray" }> = {
  sales_invoice: { label: "Bill", tone: "blue" },
  receipt: { label: "Payment", tone: "green" },
  sales_return: { label: "Return", tone: "amber" },
};
const METHOD: Record<string, string> = { cash: "Cash", bank: "Bank transfer", cheque: "Cheque" };

/** Balance in words: positive = owes us, negative = advance with us. */
function Bal({ v, strong }: { v: number; strong?: boolean }) {
  if (Math.abs(v) < 0.005) return <span className="text-muted-foreground">Rs 0</span>;
  return v > 0 ? (
    <span className={strong ? "font-semibold text-foreground" : ""}>
      <Money v={v} />
    </span>
  ) : (
    <span className="text-emerald-700">
      <Money v={-v} /> <span className="text-xs">adv</span>
    </span>
  );
}

const valid = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

export default async function CustomerLedgerPage({ params, searchParams }: PageProps<"/customers/[id]/ledger">) {
  const { id } = await params;
  const sp = await searchParams;
  const from = valid(sp.from);
  const to = valid(sp.to);
  const data = await customerLedger(Number(id));
  if (!data) notFound();
  const { customer: c, credit: cr, entries, bills } = data;

  // Lifetime totals (cancelled documents cancel out with their reversal).
  const sumOf = (t: string) => entries.filter((e) => e.type === t).reduce((s, e) => s + e.amount, 0);
  const billed = sumOf("sales_invoice");
  const paid = -sumOf("receipt");
  const returned = -sumOf("sales_return");

  // Period view: opening balance + rows in range.
  const shown = entries.filter((e) => (!from || e.date >= from) && (!to || e.date <= to));
  const opening = from ? (shown.length ? shown[0].running - shown[0].amount : entries.filter((e) => e.date < from).reduce((s, e) => s + e.amount, 0)) : 0;
  const periodIn = shown.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0);
  const periodOut = -shown.filter((e) => e.amount < 0).reduce((s, e) => s + e.amount, 0);
  const closing = opening + periodIn - periodOut;

  // Ageing of what is still owed.
  const buckets = [
    { label: "Not due yet", test: (d: number | null) => d === null || d <= 0, tone: "text-slate-900" },
    { label: "1–15 days late", test: (d: number | null) => d !== null && d >= 1 && d <= 15, tone: "text-amber-700" },
    { label: "16–30 days late", test: (d: number | null) => d !== null && d >= 16 && d <= 30, tone: "text-amber-700" },
    { label: "31–60 days late", test: (d: number | null) => d !== null && d >= 31 && d <= 60, tone: "text-red-700" },
    { label: "60+ days late", test: (d: number | null) => d !== null && d > 60, tone: "text-red-700" },
  ].map((b) => ({ ...b, amount: bills.filter((x) => b.test(x.daysLate)).reduce((s, x) => s + x.open, 0) }));

  const limit = cr.creditLimit;
  const usedPct = limit && limit > 0 ? Math.min(100, Math.round((Math.max(0, cr.exposure) / limit) * 100)) : null;
  const room = limit === null ? null : limit - cr.exposure;
  const advance = cr.balance < 0 ? -cr.balance : 0;
  const base = `/customers/${id}/ledger`;
  const one = (v: unknown) => (typeof v === "string" ? v : undefined);
  const linkTo = (patch: Record<string, string | number | null>) =>
    withParams(base, { from, to, page: one(sp.page), bpage: one(sp.bpage), all: one(sp.all) }, patch);
  // Khata opens on its last page (most recent entries); ?all=1 shows every row (for printing).
  const showAll = sp.all === "1";
  const kp = showAll
    ? { rows: shown, page: 1, pages: 1, total: shown.length, size: Math.max(1, shown.length) }
    : paginate(shown, one(sp.page) ?? String(Math.max(1, Math.ceil(shown.length / PAGE_SIZE))));
  const bp = paginate(bills, sp.bpage);

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            {String(c.name)} <span className="font-normal text-muted-foreground">· Credit ledger</span>
            {c.blocked ? <Badge label="Blocked" tone="red" /> : null}
          </span>
        }
        subtitle={[c.customer_type, c.owner_name, c.phone, c.territory, c.salesperson && `Salesperson: ${String(c.salesperson)}`].filter(Boolean).join(" · ")}
        actions={
          <>
            <Link className="btn-primary" href={`/docs/receipt/new?customer=${id}`}>
              <BanknoteIcon /> Receive payment
            </Link>
            <PrintButton />
            <Link className="btn" href={`/customers/${id}`}>
              <StoreIcon /> Shop profile
            </Link>
          </>
        }
      />

      {cr.overdueCount > 0 && (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <b>
              {cr.overdueCount} overdue bill{cr.overdueCount === 1 ? "" : "s"} · {fmtMoney(cr.overdueAmount)}
            </b>{" "}
            — new invoices for this shop are blocked until this is collected.
          </span>
        </div>
      )}

      {/* ───── Headline numbers ───── */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary
          label={advance ? "Advance with us" : "Owes now"}
          value={fmtMoney(advance || cr.balance)}
          hint={advance ? "Will be used on the next bill" : cr.balance > 0 ? `${bills.length} unpaid bill${bills.length === 1 ? "" : "s"}` : "All clear"}
          tone={advance ? "green" : cr.balance > 0 ? (cr.overdueCount ? "red" : "amber") : "green"}
        />
        <Summary label="Total billed" value={fmtMoney(billed)} hint="All invoices, ever" />
        <Summary label="Total paid" value={fmtMoney(paid)} hint="All payments received" tone="green" />
        <Summary label="Returns" value={fmtMoney(returned)} hint="Goods sent back (credited)" />
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        {/* ───── Credit limit ───── */}
        <Card title={<CardHeading icon={CreditCardIcon}>Credit limit</CardHeading>}>
          <div className="space-y-3 p-4 text-sm">
            {limit === null ? (
              <p className="text-muted-foreground">
                <b className="text-foreground">No limit set.</b> This shop can buy on credit without a cap.
              </p>
            ) : limit === 0 ? (
              <p className="text-muted-foreground">
                <b className="text-foreground">Cash only.</b> This shop must pay on delivery.
              </p>
            ) : (
              <>
                <div className="flex items-baseline justify-between">
                  <span className="text-muted-foreground">Used</span>
                  <span className="tabular-nums">
                    <b>{fmtMoney(Math.max(0, cr.exposure))}</b> of {fmtMoney(limit)}
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full ${usedPct! >= 100 ? "bg-red-500" : usedPct! >= 80 ? "bg-amber-500" : "bg-emerald-500"}`}
                    style={{ width: `${usedPct}%` }}
                  />
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-muted-foreground">Room left to sell on credit</span>
                  <b className={room! < 0 ? "text-red-700" : "text-emerald-700"}>{fmtMoney(room)}</b>
                </div>
              </>
            )}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t pt-3 text-xs">
              <dt className="text-muted-foreground">Owes on bills</dt>
              <dd className="text-right tabular-nums">
                <Bal v={cr.balance} />
              </dd>
              <dt className="text-muted-foreground">Confirmed orders not billed yet</dt>
              <dd className="text-right tabular-nums">{fmtMoney(cr.openOrders)}</dd>
              <dt className="text-muted-foreground">Credit days</dt>
              <dd className="text-right">{Number(c.credit_days) ? `${String(c.credit_days)} days to pay` : "Pay on delivery"}</dd>
              {c.credit_override ? (
                <>
                  <dt className="text-muted-foreground">Over-limit allowed</dt>
                  <dd className="text-right text-amber-700">Yes</dd>
                </>
              ) : null}
            </dl>
          </div>
        </Card>

        {/* ───── Ageing ───── */}
        <Card title={<CardHeading icon={ClockIcon}>How late is the money?</CardHeading>}>
          <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-5">
            {buckets.map((b) => (
              <div key={b.label} className="bg-card px-3 py-3">
                <div className="text-xs text-muted-foreground">{b.label}</div>
                <div className={`mt-1 font-semibold tabular-nums ${b.amount > 0 ? (b.tone === "text-slate-900" ? "text-foreground" : b.tone) : "text-muted-foreground/40"}`}>{fmtMoney(b.amount)}</div>
              </div>
            ))}
          </div>
          <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
            Based on each bill’s due date (bill date + {String(c.credit_days)} credit days).
          </p>
        </Card>
      </div>

      {/* ───── Unpaid bills ───── */}
      <Card className="mb-4" title={<CardHeading icon={ReceiptTextIcon}>{`Unpaid bills${bills.length ? ` (${bills.length})` : ""}`}</CardHeading>}>
        {bills.length === 0 ? (
          <EmptyState icon={ThumbsUpIcon} title="No unpaid bills." tone="good" />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Bill</th>
                  <th>Date</th>
                  <th>Due</th>
                  <th className="num">Bill amount</th>
                  <th className="num">Paid</th>
                  <th className="num">Still owed</th>
                  <th>Status</th>
                  <th className="num no-print"></th>
                </tr>
              </thead>
              <tbody>
                {bp.rows.map((b) => {
                  const late = b.daysLate ?? -1;
                  return (
                    <tr key={b.id} className={late > 0 ? "bg-red-50/40 dark:bg-red-500/5" : undefined}>
                      <td>
                        <Link className="font-medium text-sky-700 underline-offset-4 hover:underline dark:text-sky-400" href={docHref("sales_invoice", b.id)}>
                          {b.no}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap text-muted-foreground">{b.date}</td>
                      <td className="whitespace-nowrap text-muted-foreground">{b.dueDate ?? "—"}</td>
                      <td className="num">
                        <Money v={b.total} />
                      </td>
                      <td className="num text-emerald-700">{b.total - b.open > 0 ? <Money v={b.total - b.open} /> : <span className="text-muted-foreground/40">—</span>}</td>
                      <td className="num font-semibold">
                        <Money v={b.open} />
                      </td>
                      <td>
                        {b.daysLate === null ? (
                          <Badge label="Open" tone="gray" />
                        ) : late > 0 ? (
                          <Badge label={`${late}d overdue`} tone="red" />
                        ) : late === 0 ? (
                          <Badge label="Due today" tone="amber" />
                        ) : (
                          <Badge label={`Due in ${-late}d`} tone="blue" />
                        )}
                      </td>
                      <td className="num no-print">
                        <NextActionLink href={`/docs/receipt/new?from=${b.id}`}>Receive</NextActionLink>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Total</td>
                  <td className="num">
                    <Money v={bills.reduce((s, b) => s + b.total, 0)} />
                  </td>
                  <td className="num">
                    <Money v={bills.reduce((s, b) => s + b.total - b.open, 0)} />
                  </td>
                  <td className="num">
                    <Money v={bills.reduce((s, b) => s + b.open, 0)} />
                  </td>
                  <td colSpan={2}></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <Pager page={bp.page} pages={bp.pages} total={bp.total} size={bp.size} href={(p) => linkTo({ bpage: p })} />
        {advance > 0 && (
          <p className="border-t bg-emerald-50/60 px-4 py-2.5 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
            {fmtMoney(advance)} paid in advance is waiting to be used on the next bill.
          </p>
        )}
      </Card>

      {/* ───── Khata ───── */}
      <Card
        title={
          <CardHeading
            icon={BookOpenIcon}
            right={
              <form method="get" className="no-print flex flex-wrap items-center gap-2 text-xs font-normal">
                <label className="text-muted-foreground" htmlFor="lf">
                  From
                </label>
                <input id="lf" type="date" name="from" defaultValue={from} className="input h-8 w-auto px-2 text-xs" />
                <label className="text-muted-foreground" htmlFor="lt">
                  To
                </label>
                <input id="lt" type="date" name="to" defaultValue={to} className="input h-8 w-auto px-2 text-xs" />
                <button className="btn h-8 text-xs" type="submit">
                  Show
                </button>
                {(from || to) && (
                  <Link className="btn h-8 border-transparent bg-transparent text-xs text-muted-foreground shadow-none hover:text-foreground" href={base}>
                    <XIcon /> All time
                  </Link>
                )}
              </form>
            }
          >
            Ledger (khata) — every bill, payment and return
          </CardHeading>
        }
      >
        {entries.length === 0 ? (
          <EmptyState icon={FileTextIcon} title="No bills or payments yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Document</th>
                  <th>Details</th>
                  <th className="num">Bill (+)</th>
                  <th className="num">Paid / Return (−)</th>
                  <th className="num">Balance</th>
                </tr>
              </thead>
              <tbody>
                {kp.page > 1 && kp.rows.length > 0 && (
                  <tr className="bg-muted/50 text-muted-foreground">
                    <td className="whitespace-nowrap">{kp.rows[0].date}</td>
                    <td colSpan={4} className="italic">
                      Brought forward from page {kp.page - 1}
                    </td>
                    <td className="num">
                      <Bal v={kp.rows[0].running - kp.rows[0].amount} />
                    </td>
                  </tr>
                )}
                {from && kp.page === 1 && (
                  <tr className="bg-muted/50 text-muted-foreground">
                    <td className="whitespace-nowrap">{from}</td>
                    <td colSpan={4} className="italic">
                      Opening balance
                    </td>
                    <td className="num">
                      <Bal v={opening} />
                    </td>
                  </tr>
                )}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted-foreground">
                      Nothing in this period.
                    </td>
                  </tr>
                )}
                {kp.rows.map((e) => {
                  const t = TYPE[e.type] ?? { label: e.type, tone: "gray" as const };
                  const details = e.reversal
                    ? "Cancelled — entry reversed"
                    : e.type === "sales_invoice"
                      ? e.dueDate
                        ? `Due ${e.dueDate}`
                        : ""
                      : e.type === "receipt"
                        ? [e.method && METHOD[e.method], e.reference, e.appliedTo ? `for ${e.appliedTo}` : "kept as advance"].filter(Boolean).join(" · ")
                        : e.type === "sales_return"
                          ? `Goods back from ${e.returnFor ?? "bill"}`
                          : "";
                  return (
                    <tr key={e.key} className={e.reversal ? "text-muted-foreground/70" : undefined}>
                      <td className="whitespace-nowrap">{e.date}</td>
                      <td className="whitespace-nowrap">
                        <Badge label={e.reversal ? `${t.label} cancelled` : t.label} tone={e.reversal ? "gray" : t.tone} />{" "}
                        {isDocKind(e.type) ? (
                          <Link className="font-medium text-sky-700 underline-offset-4 hover:underline dark:text-sky-400" href={docHref(e.type, e.id)}>
                            {e.no}
                          </Link>
                        ) : (
                          e.no
                        )}
                      </td>
                      <td className="text-xs text-muted-foreground">{details}</td>
                      <td className="num whitespace-nowrap">{e.amount > 0 ? <Money v={e.amount} /> : ""}</td>
                      <td className="num whitespace-nowrap text-emerald-700">{e.amount < 0 ? <Money v={-e.amount} /> : ""}</td>
                      <td className="num whitespace-nowrap">
                        <Bal v={e.running} strong />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>{from || to ? "Period total / closing balance" : "Total / balance now"}</td>
                  <td className="num">
                    <Money v={periodIn} />
                  </td>
                  <td className="num">
                    <Money v={periodOut} />
                  </td>
                  <td className="num">
                    <Bal v={closing} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <Pager page={kp.page} pages={kp.pages} total={kp.total} size={kp.size} href={(p) => linkTo({ page: p, all: null })} />
        {(kp.pages > 1 || showAll) && (
          <div className="no-print border-t px-4 py-2 text-xs">
            {showAll ? (
              <Link className="font-medium text-sky-700 hover:underline dark:text-sky-400" href={linkTo({ all: null, page: null })}>
                Show {PAGE_SIZE} per page
              </Link>
            ) : (
              <Link className="font-medium text-sky-700 hover:underline dark:text-sky-400" href={linkTo({ all: 1, page: null })}>
                Show all {shown.length} entries (for printing)
              </Link>
            )}
          </div>
        )}
        <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
          <b>Bill (+)</b> adds to what the shop owes. <b>Paid / Return (−)</b> reduces it. <b>Balance</b> is what they owe after each entry; “adv” means
          they’ve paid in advance.
        </p>
      </Card>
    </>
  );
}
