import Link from "next/link";
import { connection } from "next/server";
import { Badge, Card, Chips, customerLedgerHref, Empty, PageHeader, Pager, Summary, withParams } from "@/components/ui";
import { fmtMoney } from "@/lib/docs-meta";
import { arAging, formOptions } from "@/server/queries";

type Row = Record<string, unknown>;
const BASE = "/reports/aging";
const PAGE_SIZE = 50;
const n = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

/** Ageing buckets, oldest last. Colours get warmer the later the money is. */
const BUCKETS = [
  { k: "not_due", label: "Not due yet", short: "Not due", bar: "bg-emerald-500", text: "" },
  { k: "d1_15", label: "1–15 days late", short: "1–15", bar: "bg-amber-300", text: "text-amber-700" },
  { k: "d16_30", label: "16–30 days late", short: "16–30", bar: "bg-amber-500", text: "text-amber-800" },
  { k: "d31_60", label: "31–60 days late", short: "31–60", bar: "bg-orange-500", text: "text-orange-700" },
  { k: "d60_plus", label: "60+ days late", short: "60+", bar: "bg-red-600", text: "text-red-700" },
] as const;
type Bucket = (typeof BUCKETS)[number]["k"];

const limitOf = (r: Row) => (r.credit_limit === null || r.credit_limit === undefined ? null : n(r.credit_limit));
const overdueOf = (r: Row) => n(r.d1_15) + n(r.d16_30) + n(r.d31_60) + n(r.d60_plus);
const isOver = (r: Row) => {
  const l = limitOf(r);
  return l !== null && n(r.total) > l;
};

const SHOWS = {
  overdue: { label: "Overdue", match: (r: Row) => overdueOf(r) > 0 },
  over: { label: "Over credit limit", match: isOver },
  advance: { label: "Paid in advance", match: (r: Row) => n(r.total) < 0 },
  blocked: { label: "Blocked", match: (r: Row) => Boolean(r.blocked) },
} as const;

const SORTS = {
  total: { label: "Owes most", cmp: (a: Row, b: Row) => n(b.total) - n(a.total) },
  late: { label: "Most days late", cmp: (a: Row, b: Row) => n(b.days_late) - n(a.days_late) || overdueOf(b) - overdueOf(a) },
  overdue: { label: "Overdue amount", cmp: (a: Row, b: Row) => overdueOf(b) - overdueOf(a) },
  name: { label: "Shop name (A–Z)", cmp: (a: Row, b: Row) => s(a.name).localeCompare(s(b.name)) },
} as const;

export default async function AgingPage({ searchParams }: PageProps<"/reports/aging">) {
  await connection();
  const sp = await searchParams;
  const [all, opts] = await Promise.all([arAging(), formOptions()]);

  const q = one(sp.q);
  const area = one(sp.area);
  const rep = one(sp.rep);
  const bucket = (BUCKETS.some((b) => b.k === one(sp.bucket)) ? one(sp.bucket) : "") as Bucket | "";
  const show = (one(sp.show) in SHOWS ? one(sp.show) : "") as keyof typeof SHOWS | "";
  const sort = (one(sp.sort) in SORTS ? one(sp.sort) : "total") as keyof typeof SORTS;
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const cur = { q, area, rep, bucket, show, sort: sort === "total" ? "" : sort };
  const href = (patch: Record<string, string | number | null>) => withParams(BASE, cur, patch);

  // Search + dropdowns first (cards count these), then bucket / status.
  const needle = q.toLowerCase();
  const matched = all.filter(
    (r) =>
      (!needle || [r.name, r.phone, r.territory, r.salesperson].some((v) => s(v).toLowerCase().includes(needle))) &&
      (!area || (area === "none" ? !r.territory_id : s(r.territory_id) === area)) &&
      (!rep || (rep === "none" ? !r.salesperson_id : s(r.salesperson_id) === rep)),
  );
  const rows = matched.filter((r) => (!bucket || n(r[bucket]) > 0) && (!show || SHOWS[show].match(r))).sort(SORTS[sort].cmp);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pg = Math.min(page, pages);
  const shown = rows.slice((pg - 1) * PAGE_SIZE, pg * PAGE_SIZE);

  const sum = (list: Row[], k: string) => list.reduce((t, r) => t + n(r[k]), 0);
  const owed = matched.filter((r) => n(r.total) > 0);
  const totalOwed = sum(owed, "total");
  const totalOverdue = matched.reduce((t, r) => t + overdueOf(r), 0);
  const anyFilter = Boolean(q || area || rep || bucket || show);

  return (
    <>
      <PageHeader
        title="Receivables (Aging)"
        subtitle="Who owes you, how much, and how late. Click a box to see only those shops."
        actions={
          <Link className="btn-primary" href="/docs/receipt/new">
            + Receive payment
          </Link>
        }
      />

      {/* ───── Totals + ageing boxes (click = filter) ───── */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Summary
          label="Total owed to you"
          value={fmtMoney(totalOwed)}
          hint={`${owed.length} shop${owed.length === 1 ? "" : "s"}`}
          href={href({ bucket: null, show: null })}
          active={!bucket && !show}
        />
        <Summary
          label="Overdue (past due date)"
          value={fmtMoney(totalOverdue)}
          hint={totalOwed > 0 ? `${Math.round((totalOverdue / totalOwed) * 100)}% of what is owed` : "Nothing owed"}
          tone={totalOverdue > 0 ? "red" : "green"}
          href={href({ show: show === "overdue" ? null : "overdue", bucket: null })}
          active={show === "overdue"}
        />
        <Summary
          label="Over credit limit"
          value={matched.filter(isOver).length}
          hint="Shops that can't buy more on credit"
          tone={matched.some(isOver) ? "amber" : undefined}
          href={href({ show: show === "over" ? null : "over", bucket: null })}
          active={show === "over"}
        />
      </div>

      <Card className="mb-4">
        <div className="px-4 pt-3 text-xs font-medium uppercase tracking-wide text-slate-500">How late is the money?</div>
        {/* Stacked bar of the whole book */}
        <div className="mx-4 mt-2 flex h-3 overflow-hidden rounded-full bg-slate-100">
          {BUCKETS.map((b) => {
            const v = Math.max(0, sum(matched, b.k));
            const pct = totalOwed > 0 ? (v / totalOwed) * 100 : 0;
            return pct > 0 ? <div key={b.k} className={b.bar} style={{ width: `${pct}%` }} title={`${b.label}: ${fmtMoney(v)}`} /> : null;
          })}
        </div>
        <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-5">
          {BUCKETS.map((b) => {
            const v = sum(matched, b.k);
            const shops = matched.filter((r) => n(r[b.k]) > 0).length;
            const on = bucket === b.k;
            return (
              <Link
                key={b.k}
                href={href({ bucket: on ? null : b.k, show: null })}
                scroll={false}
                className={`rounded-lg border px-3 py-2 transition hover:border-sky-300 ${on ? "border-sky-500 ring-1 ring-sky-500" : "border-slate-200"}`}
              >
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <span className={`h-2 w-2 rounded-full ${b.bar}`} />
                  {b.label}
                </div>
                <div className={`mt-0.5 font-semibold tabular-nums ${v > 0 ? b.text || "text-slate-900" : "text-slate-400"}`}>{fmtMoney(v)}</div>
                <div className="text-xs text-slate-400">
                  {shops} shop{shops === 1 ? "" : "s"}
                </div>
              </Link>
            );
          })}
        </div>
      </Card>

      <Card>
        {/* ───── Search + filters ───── */}
        <form method="get" action={BASE} className="grid gap-3 border-b border-slate-200 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[minmax(220px,2fr)_repeat(3,minmax(140px,1fr))_auto]">
          {bucket && <input type="hidden" name="bucket" value={bucket} />}
          {show && <input type="hidden" name="show" value={show} />}
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Search</span>
            <input type="search" name="q" defaultValue={q} placeholder="Shop, phone, area or salesperson…" className="input py-1.5" />
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Area</span>
            <select name="area" defaultValue={area} className="input py-1.5">
              <option value="">All areas</option>
              {opts.territories.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              <option value="none">— No area —</option>
            </select>
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Salesperson</span>
            <select name="rep" defaultValue={rep} className="input py-1.5">
              <option value="">All salespersons</option>
              {opts.salespersons.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="none">— Not assigned —</option>
            </select>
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
          <div className="flex items-end gap-2">
            <button className="btn" type="submit">
              Apply
            </button>
            {anyFilter && (
              <Link className="pb-2 text-sky-700 hover:underline" href={BASE}>
                Clear
              </Link>
            )}
          </div>
        </form>

        <Chips
          items={[
            { key: "all", label: "All", href: href({ show: null, bucket: null }), active: !show && !bucket, count: matched.length },
            ...Object.entries(SHOWS).map(([k, x]) => ({
              key: k,
              label: x.label,
              href: href({ show: show === k ? null : k, bucket: null }),
              active: show === k,
              count: matched.filter(x.match).length,
            })),
          ]}
          right={
            <>
              {bucket && <span className="mr-2 rounded bg-sky-50 px-1.5 py-0.5 text-sky-800">Only: {BUCKETS.find((b) => b.k === bucket)?.label}</span>}
              {rows.length ? `Showing ${(pg - 1) * PAGE_SIZE + 1}–${Math.min(pg * PAGE_SIZE, rows.length)} of ${rows.length}` : "Nothing to show"}
            </>
          }
        />

        {all.length === 0 ? (
          <Empty>No one owes anything. 👍</Empty>
        ) : shown.length === 0 ? (
          <Empty>
            No shop matches these filters.{" "}
            <Link className="text-sky-700 hover:underline" href={BASE}>
              Clear filters
            </Link>
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Shop</th>
                  {BUCKETS.map((b) => (
                    <th key={b.k} className={`num ${bucket === b.k ? "bg-sky-50" : ""}`}>
                      {b.short}
                    </th>
                  ))}
                  <th className="num">Total owed</th>
                  <th className="num">Credit limit</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const total = n(r.total);
                  const lim = limitOf(r);
                  return (
                    <tr key={s(r.id)} className="hover:bg-slate-50">
                      <td className="min-w-48">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link className="font-medium text-sky-700 hover:underline" href={customerLedgerHref(s(r.id))}>
                            {s(r.name)}
                          </Link>
                          {Boolean(r.blocked) && <Badge label="Blocked" tone="red" />}
                        </div>
                        <div className="text-xs text-slate-500">
                          {[r.territory, r.salesperson, r.phone].filter(Boolean).map(s).join(" · ") || "—"}
                        </div>
                      </td>
                      {BUCKETS.map((b) => (
                        <td key={b.k} className={`num whitespace-nowrap ${n(r[b.k]) > 0 ? b.text : "text-slate-300"} ${bucket === b.k ? "bg-sky-50/60" : ""}`}>
                          {n(r[b.k]) ? fmtMoney(n(r[b.k])) : "—"}
                        </td>
                      ))}
                      <td className="num whitespace-nowrap">
                        <div className={`font-semibold ${total < 0 ? "text-emerald-700" : ""}`}>{fmtMoney(total)}</div>
                        {total < 0 ? (
                          <div className="text-xs text-emerald-700">advance</div>
                        ) : n(r.days_late) > 0 ? (
                          <div className="text-xs font-medium text-red-600">oldest {n(r.days_late)} days late</div>
                        ) : null}
                        {total > 0 && (
                          <div className="ml-auto mt-1 flex h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
                            {BUCKETS.map((b) =>
                              n(r[b.k]) > 0 ? <div key={b.k} className={b.bar} style={{ width: `${(n(r[b.k]) / total) * 100}%` }} /> : null,
                            )}
                          </div>
                        )}
                      </td>
                      <td className="num whitespace-nowrap text-xs">
                        {lim === null ? (
                          <span className="text-slate-400">No limit</span>
                        ) : lim === 0 ? (
                          <Badge label="Cash only" tone="amber" />
                        ) : (
                          <>
                            <div className={isOver(r) ? "font-medium text-red-700" : "text-slate-600"}>{fmtMoney(lim)}</div>
                            {isOver(r) && <div className="text-red-600">over by {fmtMoney(total - lim)}</div>}
                          </>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-right">
                        <span className="inline-flex items-center gap-1">
                          {total > 0 && (
                            <Link className="rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50" href={`/docs/receipt/new?customer=${s(r.id)}`}>
                              Receive
                            </Link>
                          )}
                          <Link className="rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50" href={customerLedgerHref(s(r.id))}>
                            Ledger
                          </Link>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="font-semibold">
                  <td>Total ({rows.length} shops)</td>
                  {BUCKETS.map((b) => (
                    <td key={b.k} className="num whitespace-nowrap">
                      {fmtMoney(sum(rows, b.k))}
                    </td>
                  ))}
                  <td className="num whitespace-nowrap">{fmtMoney(sum(rows, "total"))}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <Pager page={pg} pages={pages} href={(p) => href({ page: p })} />
      </Card>
    </>
  );
}
