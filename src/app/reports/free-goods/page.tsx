import Link from "next/link";
import { connection } from "next/server";
import { ArrowRightIcon, GiftIcon, PackageCheckIcon, PlusIcon, SearchXIcon } from "lucide-react";
import { FilterField, KpiGrid, ReportEmpty, ReportFilters, ReportLink, ReportSection, ReportTable } from "@/components/ReportKit";
import { Chips, PageHeader, Pager, paginate, Summary, TabLink, withParams } from "@/components/ui";
import { docHref, fmtMoney, fmtQty } from "@/lib/docs-meta";
import { freeGoodsReport } from "@/server/queries";
import { today } from "@/server/util";

const BASE = "/reports/free-goods";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
const pcs = (k: number) => `${k.toLocaleString("en-PK")} pcs`;

/** "2026-12-05" → "5 Dec 2026" */
function fmtDate(x: string) {
  const [y, m, d] = x.split("-").map(Number);
  if (!y || !m || !d) return x;
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}

const VIEWS = {
  received: "Received",
  suppliers: "By supplier",
  items: "By item",
  pending: "Still to come",
} as const;
type View = keyof typeof VIEWS;

const SORTS = {
  new: "Newest first",
  free: "Most free pieces",
  value: "Most money saved",
} as const;
type Sort = keyof typeof SORTS;

type Group = { key: string; label: string; sub?: string; receipts: Set<number>; others: Set<string>; paid: number; free: number; saved: number; amount: number };

/** Green pill: "+4 free · 4.2%" */
function FreePill({ free, paid }: { free: number; paid: number }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200">
      <GiftIcon className="size-3" aria-hidden /> +{free.toLocaleString("en-PK")} free{paid > 0 ? ` · ${pct(free, paid).toFixed(1)}%` : ""}
    </span>
  );
}

export default async function FreeGoodsPage({ searchParams }: PageProps<"/reports/free-goods">) {
  await connection();
  const sp = await searchParams;
  const t = today();

  // ───── period quick picks ─────
  const monthStart = `${t.slice(0, 8)}01`;
  const lastMonthEnd = (() => {
    const d = new Date(`${monthStart}T00:00:00Z`);
    d.setUTCDate(0);
    return d.toISOString().slice(0, 10);
  })();
  const PERIODS = {
    month: { label: "This month", from: monthStart, to: t },
    lastmonth: { label: "Last month", from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
    year: { label: "This year", from: `${t.slice(0, 4)}-01-01`, to: t },
  } as const;

  const view = (one(sp.view) in VIEWS ? one(sp.view) : "received") as View;
  const sort = (one(sp.sort) in SORTS ? one(sp.sort) : "new") as Sort;
  const q = one(sp.q);
  const supplier = one(sp.supplier);
  const item = one(sp.item);
  const period = one(sp.period) in PERIODS ? (one(sp.period) as keyof typeof PERIODS) : "";
  const from = period ? PERIODS[period].from : isDate(one(sp.from)) ? one(sp.from) : "";
  const to = period ? PERIODS[period].to : isDate(one(sp.to)) ? one(sp.to) : "";
  const cur = { view: view === "received" ? "" : view, sort: sort === "new" ? "" : sort, q, supplier, item, period, from: period ? "" : from, to: period ? "" : to };
  const href = (patch: Record<string, string | number | null>) => withParams(BASE, cur, patch);

  const { received, pending } = await freeGoodsReport();
  const suppliers = [...new Set([...received.map((r) => r.supplier), ...pending.map((r) => r.supplier)])].sort();
  const items = [...new Set([...received.map((r) => r.item), ...pending.map((r) => r.item)])].sort();

  // ───── filtering ─────
  const needle = q.toLowerCase();
  const textHit = (...vals: (string | null)[]) => !needle || vals.some((v) => (v ?? "").toLowerCase().includes(needle));
  const rows = received.filter(
    (r) =>
      textHit(r.item, r.code, r.supplier, r.grnNo, r.poNo) &&
      (!supplier || r.supplier === supplier) &&
      (!item || r.item === item) &&
      (!from || r.date >= from) &&
      (!to || r.date <= to),
  );
  type Rec = (typeof rows)[number];
  const pend = pending.filter((r) => textHit(r.item, r.code, r.supplier, r.poNo) && (!supplier || r.supplier === supplier) && (!item || r.item === item));

  // ───── totals ─────
  const freePcs = rows.reduce((s, r) => s + r.freeQty, 0);
  const paidPcs = rows.reduce((s, r) => s + r.paidQty, 0);
  const saved = rows.reduce((s, r) => s + r.freeQty * r.rate, 0);
  const worth = rows.reduce((s, r) => s + r.freeQty * (r.sellRate || r.rate), 0);
  const paidAmount = rows.reduce((s, r) => s + r.amount, 0);
  const stillDue = pend.reduce((s, r) => s + Math.max(0, r.promised - r.received), 0);
  const stillDueValue = pend.reduce((s, r) => s + Math.max(0, r.promised - r.received) * r.rate, 0);
  const grnCount = new Set(rows.map((r) => r.grnId)).size;

  // ───── grouped views ─────
  const group = (keyOf: (r: Rec) => string, other: (r: Rec) => string, sub?: (r: Rec) => string) => {
    const m = new Map<string, Group>();
    for (const r of rows) {
      const k = keyOf(r);
      const g = m.get(k) ?? { key: k, label: k, sub: sub?.(r), receipts: new Set<number>(), others: new Set<string>(), paid: 0, free: 0, saved: 0, amount: 0 };
      g.receipts.add(r.grnId);
      g.others.add(other(r));
      g.paid += r.paidQty;
      g.free += r.freeQty;
      g.saved += r.freeQty * r.rate;
      g.amount += r.amount;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.saved - a.saved);
  };
  const bySupplier = group((r) => r.supplier, (r) => r.item);
  const byItem = group((r) => r.item, (r) => r.supplier, (r) => r.code);
  const groups = view === "suppliers" ? bySupplier : byItem;
  const maxSaved = Math.max(1, ...groups.map((g) => g.saved));

  const sortedRows = [...rows].sort((a, b) =>
    sort === "free" ? b.freeQty - a.freeQty : sort === "value" ? b.freeQty * b.rate - a.freeQty * a.rate : b.date.localeCompare(a.date) || b.grnId - a.grnId,
  );
  const recPg = paginate(sortedRows, sp.page);
  const grpPg = paginate(groups, sp.page);
  const pendPg = paginate(pend, sp.page);
  const pg = view === "received" ? recPg : view === "pending" ? pendPg : grpPg;
  const counts: Record<View, number> = { received: rows.length, suppliers: bySupplier.length, items: byItem.length, pending: pend.length };
  const anyFilter = Boolean(q || supplier || item || from || to);
  const clearHref = withParams(BASE, { view: cur.view });

  const newPo = (
    <Link className="btn-primary" href="/docs/purchase_order/new">
      <PlusIcon /> New Purchase Order
    </Link>
  );
  const linkCls = "font-medium text-sky-700 underline-offset-4 hover:underline";
  const subLinkCls = "underline-offset-4 hover:text-sky-700 hover:underline";

  return (
    <>
      <PageHeader
        title="Free Goods (Schemes)"
        subtitle="Free pieces suppliers give with your orders: what you got, what it saved you, and what is still owed."
        actions={newPo}
      />

      {/* ───── Cards ───── */}
      <KpiGrid>
        <Summary
          label="Free pieces received"
          value={pcs(freePcs)}
          hint={freePcs ? `${grnCount} goods receipt${grnCount === 1 ? "" : "s"} · ${pct(freePcs, paidPcs).toFixed(1)}% on top of paid` : "None in this period"}
          tone={freePcs ? "green" : undefined}
          href={href({ view: null, page: null })}
          active={view === "received"}
        />
        <Summary
          label="Money saved"
          value={fmtMoney(saved)}
          hint={saved ? `At buying price · ${pct(saved, paidAmount + saved).toFixed(1)}% off your cost` : "At buying price"}
          tone={saved ? "green" : undefined}
        />
        <Summary label="Extra sales value" value={fmtMoney(worth)} hint="If all free pieces are sold at your selling price" />
        <Summary
          label="Still to come"
          value={pcs(stillDue)}
          hint={stillDue ? `${fmtMoney(stillDueValue)} promised on open orders` : "Suppliers have given everything promised"}
          tone={stillDue ? "amber" : undefined}
          href={href({ view: "pending", page: null })}
          active={view === "pending"}
        />
      </KpiGrid>

      {/* ───── Filters ───── */}
      <ReportFilters
        action={BASE}
        hidden={{ view: view === "received" ? "" : view, sort: sort === "new" ? "" : sort }}
        resetHref={clearHref}
        canReset={anyFilter}
        top={
          <>
            <nav className="flex flex-wrap gap-1.5 border-b px-3 py-2.5" aria-label="Free goods views">
              {(Object.keys(VIEWS) as View[]).map((v) => (
                <TabLink key={v} href={href({ view: v === "received" ? null : v, page: null })} active={view === v} label={VIEWS[v]} count={counts[v]} />
              ))}
            </nav>
            {view !== "pending" ? (
              <Chips
                label="Period:"
                items={[
                  { key: "all", label: "All time", href: href({ period: null, from: null, to: null, page: null }), active: !from && !to },
                  ...Object.entries(PERIODS).map(([k, p]) => ({ key: k, label: p.label, href: href({ period: k, from: null, to: null, page: null }), active: period === k })),
                  ...((from || to) && !period
                    ? [{ key: "custom", label: `${from ? fmtDate(from) : "Start"} – ${to ? fmtDate(to) : "today"}`, href: href({}), active: true }]
                    : []),
                ]}
              />
            ) : (
              <p className="border-b px-4 py-2.5 text-xs text-muted-foreground">Open purchase orders where the supplier promised free pieces that haven&apos;t arrived yet.</p>
            )}
            {view === "received" && (
              <Chips
                label="Sort:"
                items={(Object.keys(SORTS) as Sort[]).map((k) => ({ key: k, label: SORTS[k], href: href({ sort: k === "new" ? null : k, page: null }), active: sort === k }))}
              />
            )}
          </>
        }
      >
        <FilterField label="Search" size="lg">
          <input type="search" name="q" defaultValue={q} placeholder="Item, supplier, GRN or PO no…" className="input" />
        </FilterField>
        <FilterField label="Supplier">
          <select name="supplier" defaultValue={supplier} className="input">
            <option value="">All suppliers</option>
            {suppliers.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Item">
          <select name="item" defaultValue={item} className="input">
            <option value="">All items</option>
            {items.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </FilterField>
        <FilterField label="From" size="sm">
          <input type="date" name="from" defaultValue={from} className="input" disabled={view === "pending"} />
        </FilterField>
        <FilterField label="To" size="sm">
          <input type="date" name="to" defaultValue={to} className="input" disabled={view === "pending"} />
        </FilterField>
      </ReportFilters>

      {/* ───── Views ───── */}
      <ReportSection
        title={VIEWS[view]}
        icon={GiftIcon}
        description={pg.total ? `${pg.total} row${pg.total === 1 ? "" : "s"}` : undefined}
        note={
          <details>
            <summary className="cursor-pointer font-medium text-foreground">How free goods work</summary>
            <ol className="mt-2 grid gap-2 sm:grid-cols-3">
              <li className="rounded-md bg-muted/60 p-2.5">
                <b>1. Enter them.</b> On a Purchase Order or Goods Receipt, type free pieces in the green <b>Free pcs</b> column. Choose <i>Extra</i> (on top) or{" "}
                <i>Included</i> (inside the qty).
              </li>
              <li className="rounded-md bg-muted/60 p-2.5">
                <b>2. Stock at Rs 0.</b> They go into stock as a separate zero-cost entry and are never billed by the supplier.
              </li>
              <li className="rounded-md bg-muted/60 p-2.5">
                <b>3. Cost goes down.</b> <b>Real cost / pc</b> = what you paid ÷ (paid + free). Your profit on every piece sold goes up.
              </li>
            </ol>
          </details>
        }
      >
        {received.length === 0 && pending.length === 0 ? (
          <ReportEmpty icon={GiftIcon} title="No free goods yet" action={newPo}>
            When a supplier gives free pieces (e.g. 95 paid + 5 free), type them in the green <b>Free pcs</b> column on the Purchase Order or Goods Receipt. They will
            show up here.
          </ReportEmpty>
        ) : pg.total === 0 ? (
          <ReportEmpty icon={view === "pending" ? PackageCheckIcon : SearchXIcon} title={view === "pending" ? "Nothing still to come." : "Nothing matches these filters."}>
            {anyFilter && <ReportLink href={clearHref}>Clear filters</ReportLink>}
          </ReportEmpty>
        ) : view === "received" ? (
          <ReportTable>
            <thead>
              <tr>
                <th>Date</th>
                <th>Goods receipt</th>
                <th>Item</th>
                <th>Deal</th>
                <th className="num">Saved</th>
                <th className="num">Real cost / pc</th>
              </tr>
            </thead>
            <tbody>
              {recPg.rows.map((r) => {
                const real = r.paidQty ? r.amount / (r.paidQty + r.freeQty) : 0;
                return (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-muted-foreground">{fmtDate(r.date)}</td>
                    <td className="whitespace-nowrap">
                      <Link className={linkCls} href={docHref("grn", r.grnId)}>
                        {r.grnNo}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        <Link className={subLinkCls} href={href({ supplier: r.supplier, page: null })} title="Only this supplier">
                          {r.supplier}
                        </Link>
                        {r.poId && (
                          <>
                            {" · "}
                            <Link className={subLinkCls} href={docHref("purchase_order", r.poId)}>
                              {r.poNo}
                            </Link>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="min-w-44">
                      <Link className="font-medium text-foreground underline-offset-4 hover:text-sky-700 hover:underline" href={href({ item: r.item, page: null })} title="Only this item">
                        {r.item}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {r.code} · {r.warehouse}
                        {r.batch ? ` · batch ${r.batch}` : ""}
                      </div>
                    </td>
                    <td className="whitespace-nowrap">
                      <div className="text-sm">{r.paidQty ? `${fmtQty(r.paidQty, r.ppc)} paid` : <span className="text-muted-foreground">Free only</span>}</div>
                      <div className="mt-0.5">
                        <FreePill free={r.freeQty} paid={r.paidQty} />
                      </div>
                    </td>
                    <td className="num whitespace-nowrap font-medium text-emerald-700">{fmtMoney(r.freeQty * r.rate)}</td>
                    <td className="num whitespace-nowrap">
                      {r.paidQty ? (
                        <>
                          <div className="font-semibold">{fmtMoney(real)}</div>
                          <div className="text-xs text-muted-foreground">
                            <span className="line-through">{fmtMoney(r.rate)}</span>{" "}
                            <span className="text-emerald-700">−{pct(r.rate - real, r.rate).toFixed(1)}%</span>
                          </div>
                        </>
                      ) : (
                        <span className="text-emerald-700">Rs 0 (free)</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={3}>Total ({rows.length} lines)</td>
                <td className="whitespace-nowrap">
                  {pcs(paidPcs)} paid + <span className="text-emerald-700">{pcs(freePcs)} free</span>
                </td>
                <td className="num whitespace-nowrap text-emerald-700">{fmtMoney(saved)}</td>
                <td></td>
              </tr>
            </tfoot>
          </ReportTable>
        ) : view === "pending" ? (
          <ReportTable>
            <thead>
              <tr>
                <th>Purchase order</th>
                <th>Item</th>
                <th>Free pieces</th>
                <th className="num">Still to come</th>
                <th className="no-print"></th>
              </tr>
            </thead>
            <tbody>
              {pendPg.rows.map((r) => {
                const due = Math.max(0, r.promised - r.received);
                return (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap">
                      <Link className={linkCls} href={docHref("purchase_order", r.poId)}>
                        {r.poNo}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {r.supplier} · {fmtDate(r.date)}
                      </div>
                    </td>
                    <td>
                      <div className="font-medium text-foreground">{r.item}</div>
                      <div className="text-xs text-muted-foreground">{r.code}</div>
                    </td>
                    <td className="min-w-40">
                      <div className="text-xs text-muted-foreground">
                        {fmtQty(r.received, r.ppc)} of {fmtQty(r.promised, r.ppc)} received
                      </div>
                      <div className="mt-1 h-1.5 w-32 overflow-hidden rounded-full bg-muted">
                        <div className="h-full bg-emerald-500" style={{ width: `${pct(r.received, r.promised)}%` }} />
                      </div>
                    </td>
                    <td className="num whitespace-nowrap">
                      <div className="font-semibold text-amber-700">{fmtQty(due, r.ppc)}</div>
                      <div className="text-xs text-muted-foreground">worth {fmtMoney(due * r.rate)}</div>
                    </td>
                    <td className="no-print whitespace-nowrap text-right">
                      <Link
                        className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100"
                        href={`/docs/grn/new?from=${r.poId}`}
                      >
                        Receive (GRN) <ArrowRightIcon className="size-3.5" aria-hidden />
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ReportTable>
        ) : (
          <ReportTable>
            <thead>
              <tr>
                <th>{view === "suppliers" ? "Supplier" : "Item"}</th>
                <th className="num">Receipts</th>
                <th>Paid + free</th>
                <th className="num">Free rate</th>
                <th>Saved</th>
                {view === "items" && <th className="num">Avg cost / pc</th>}
                <th className="no-print"></th>
              </tr>
            </thead>
            <tbody>
              {grpPg.rows.map((g) => (
                <tr key={g.key}>
                  <td className="min-w-44">
                    <div className="font-medium text-foreground">{g.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {g.sub ? `${g.sub} · ` : ""}
                      {g.others.size} {view === "suppliers" ? "item" : "supplier"}
                      {g.others.size === 1 ? "" : "s"}
                    </div>
                  </td>
                  <td className="num">{g.receipts.size}</td>
                  <td className="whitespace-nowrap">
                    {pcs(g.paid)} + <span className="font-medium text-emerald-700">{pcs(g.free)}</span>
                  </td>
                  <td className="num whitespace-nowrap">{g.paid ? `${pct(g.free, g.paid).toFixed(1)}%` : "Free only"}</td>
                  <td className="min-w-40">
                    <div className="font-medium text-emerald-700">{fmtMoney(g.saved)}</div>
                    <div className="mt-1 h-1.5 w-32 overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-emerald-500" style={{ width: `${pct(g.saved, maxSaved)}%` }} />
                    </div>
                  </td>
                  {view === "items" && (
                    <td className="num whitespace-nowrap">
                      {g.paid ? (
                        <>
                          <div className="font-semibold">{fmtMoney(g.amount / (g.paid + g.free))}</div>
                          <div className="text-xs text-muted-foreground line-through">{fmtMoney(g.amount / g.paid)}</div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                  )}
                  <td className="no-print whitespace-nowrap text-right">
                    <Link
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50"
                      href={href(view === "suppliers" ? { view: null, supplier: g.key, page: null } : { view: null, item: g.key, page: null })}
                    >
                      See deals <ArrowRightIcon className="size-3.5" aria-hidden />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </ReportTable>
        )}

        <Pager page={pg.page} pages={pg.pages} total={pg.total} size={pg.size} href={(p) => href({ page: p })} />
      </ReportSection>
    </>
  );
}
