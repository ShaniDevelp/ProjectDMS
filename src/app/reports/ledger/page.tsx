import Link from "next/link";
import { connection } from "next/server";
import { Badge, Card, Chips, Empty, PageHeader, Pager, Summary, withParams } from "@/components/ui";
import { docHref, fmtMoney, fmtQty, isDocKind } from "@/lib/docs-meta";
import { formOptions, stockLedgerReport } from "@/server/queries";

const BASE = "/reports/ledger";
const n = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Why stock moved, in plain words. */
const TYPES: Record<string, { label: string; tone: "green" | "blue" | "amber" | "gray" | "red" }> = {
  grn: { label: "Received from supplier", tone: "green" },
  sales_invoice: { label: "Sold", tone: "blue" },
  sales_return: { label: "Returned by shop", tone: "amber" },
  stock_transfer: { label: "Transfer", tone: "gray" },
  stock_adjustment: { label: "Adjustment", tone: "red" },
};

function fmtDate(x: string) {
  const [y, m, d] = x.split("-").map(Number);
  if (!y || !m || !d) return x;
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}

export default async function LedgerPage({ searchParams }: PageProps<"/reports/ledger">) {
  await connection();
  const sp = await searchParams;
  const item = one(sp.item);
  const place = one(sp.place);
  const from = isDate(one(sp.from)) ? one(sp.from) : "";
  const to = isDate(one(sp.to)) ? one(sp.to) : "";
  const type = one(sp.type) in TYPES ? one(sp.type) : "";
  const dir = one(sp.dir) === "in" || one(sp.dir) === "out" ? (one(sp.dir) as "in" | "out") : "";
  const page = Math.max(1, Number(one(sp.page)) || 1);

  const filter = {
    itemId: Number(item) || undefined,
    warehouseId: Number(place) || undefined,
    from: from || undefined,
    to: to || undefined,
    type: type || undefined,
    dir: dir || undefined,
  };
  const [first, opts] = await Promise.all([stockLedgerReport({ ...filter, page }), formOptions()]);
  let data = first;
  // Page number past the end (e.g. after narrowing a filter): show the last page instead.
  if (!data.rows.length && data.total > 0) data = await stockLedgerReport({ ...filter, page: Math.ceil(data.total / data.pageSize) });
  const { rows, total, pageSize, byType, balance, page: pg } = data;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const cur = { item, place, from, to, type, dir };
  const href = (patch: Record<string, string | number | null>) => withParams(BASE, cur, patch);

  const sum = (k: string) => byType.reduce((t, r) => t + n(r[k]), 0);
  const moves = sum("moves");
  const itemOpt = opts.items.find((i) => String(i.id) === item);
  const placeOpt = opts.warehouses.find((w) => String(w.id) === place);
  const ppc = itemOpt?.pcs_per_carton ?? 1;
  // Pieces only add up for one item; across items show value.
  const qtyText = (q: number) => (itemOpt ? fmtQty(q, ppc) : `${q.toLocaleString("en-PK")} pcs`);
  const anyFilter = Boolean(item || place || from || to || type || dir);

  return (
    <>
      <PageHeader
        title="Stock Ledger"
        subtitle="Every time stock went in or out, and why. Pick an item to follow its full history."
        actions={
          <Link className="btn" href="/reports/stock">
            Stock balance →
          </Link>
        }
      />

      {/* ───── Totals ───── */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="Movements" value={moves.toLocaleString("en-PK")} hint={anyFilter ? "Matching your filters" : "All time"} href={href({ dir: null, type: null })} active={!dir && !type} />
        <Summary
          label="Stock in"
          value={fmtMoney(sum("in_value"))}
          hint={qtyText(sum("in_qty"))}
          tone="green"
          href={href({ dir: dir === "in" ? null : "in" })}
          active={dir === "in"}
        />
        <Summary
          label="Stock out"
          value={fmtMoney(sum("out_value"))}
          hint={qtyText(sum("out_qty"))}
          tone="amber"
          href={href({ dir: dir === "out" ? null : "out" })}
          active={dir === "out"}
        />
        {balance ? (
          <Summary
            label={`In stock now${placeOpt ? ` · ${placeOpt.name}` : ""}`}
            value={fmtQty(n(balance.qty), ppc)}
            hint={`${fmtMoney(n(balance.value))} · ${itemOpt?.name ?? ""}`}
          />
        ) : (
          <Summary label="Net change" value={fmtMoney(sum("in_value") - sum("out_value"))} hint="Value in − value out" />
        )}
      </div>

      <Card>
        {/* ───── Filters ───── */}
        <form method="get" action={BASE} className="grid gap-3 border-b border-slate-200 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[minmax(200px,2fr)_minmax(150px,1fr)_minmax(130px,1fr)_minmax(130px,1fr)_auto]">
          {type && <input type="hidden" name="type" value={type} />}
          {dir && <input type="hidden" name="dir" value={dir} />}
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Item</span>
            <select name="item" defaultValue={item} className="input py-1.5">
              <option value="">All items</option>
              {opts.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.code})
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Place</span>
            <select name="place" defaultValue={place} className="input py-1.5">
              <option value="">All places</option>
              {opts.warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {w.kind === "van" ? " (van)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">From</span>
            <input type="date" name="from" defaultValue={from} className="input py-1.5" />
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">To</span>
            <input type="date" name="to" defaultValue={to} className="input py-1.5" />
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
          label="Reason:"
          items={[
            { key: "all", label: "All", href: href({ type: null }), active: !type, count: moves },
            ...Object.entries(TYPES).map(([k, t]) => ({
              key: k,
              label: t.label,
              href: href({ type: type === k ? null : k }),
              active: type === k,
              count: n(byType.find((r) => r.voucher_type === k)?.moves),
            })),
          ]}
          right={total ? `Showing ${(pg - 1) * pageSize + 1}–${Math.min(pg * pageSize, total)} of ${total}` : "Nothing to show"}
        />

        {total === 0 ? (
          <Empty>
            {anyFilter ? (
              <>
                No movements match these filters.{" "}
                <Link className="text-sky-700 hover:underline" href={BASE}>
                  Clear filters
                </Link>
              </>
            ) : (
              "No stock movements yet."
            )}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Reason · Document</th>
                  {!item && <th>Item</th>}
                  <th>Place</th>
                  <th className="num">In / Out</th>
                  <th className="num">Rate</th>
                  <th className="num">Value</th>
                  <th className="num">Left after</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const p = n(r.pcs_per_carton);
                  const vt = s(r.voucher_type);
                  const t = TYPES[vt] ?? { label: vt, tone: "gray" as const };
                  const q = n(r.qty);
                  const rev = Boolean(r.reverses_id);
                  return (
                    <tr key={s(r.id)} className={rev ? "bg-slate-50/60 text-slate-400" : "hover:bg-slate-50"}>
                      <td className="whitespace-nowrap">
                        <div>{fmtDate(s(r.doc_date))}</div>
                        <div className="text-xs text-slate-400">
                          {new Date(s(r.posted_at)).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit" })}
                        </div>
                      </td>
                      <td className="min-w-44">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge label={t.label} tone={t.tone} />
                          {rev && <Badge label="Cancelled (reversed)" tone="gray" />}
                        </div>
                        <div className="mt-0.5 text-xs">
                          {isDocKind(vt) ? (
                            <Link className="font-medium text-sky-700 hover:underline" href={docHref(vt, n(r.voucher_id))}>
                              {s(r.doc_no) || `#${n(r.voucher_id)}`}
                            </Link>
                          ) : (
                            s(r.doc_no)
                          )}
                          {r.party ? <span className="text-slate-500"> · {s(r.party)}</span> : null}
                        </div>
                      </td>
                      {!item && (
                        <td>
                          <Link className="text-slate-800 hover:text-sky-700 hover:underline" href={href({ item: s(r.item_id), page: null })} title="Show only this item">
                            {s(r.item)}
                          </Link>
                          <div className="text-xs text-slate-400">
                            {s(r.code)}
                            {r.batch_no ? ` · batch ${s(r.batch_no)}` : ""}
                          </div>
                        </td>
                      )}
                      <td className="whitespace-nowrap">
                        {s(r.warehouse)}
                        {r.place_kind === "van" && <span className="ml-1 text-xs text-slate-400">(van)</span>}
                        {item && r.batch_no ? <div className="text-xs text-slate-400">batch {s(r.batch_no)}</div> : null}
                      </td>
                      <td className={`num whitespace-nowrap font-medium ${rev ? "" : q < 0 ? "text-red-700" : "text-emerald-700"}`}>
                        {q > 0 ? "+" : "−"}
                        {fmtQty(Math.abs(q), p)}
                      </td>
                      <td className="num whitespace-nowrap">{n(r.rate) ? fmtMoney(n(r.rate)) : <span className="text-emerald-700">free</span>}</td>
                      <td className="num whitespace-nowrap">{fmtMoney(n(r.value_change))}</td>
                      <td className="num whitespace-nowrap">
                        <div>{fmtQty(n(r.qty_after), p)}</div>
                        <div className="text-xs text-slate-400">avg {fmtMoney(n(r.valuation_rate_after))}/pc</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager page={pg} pages={pages} href={(p) => href({ page: p })} />
        <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500">
          Rows are never edited. When a document is cancelled, a grey <b>reversed</b> row puts the stock back. <b>Left after</b> is the stock of that item at
          that place right after the movement; <b>avg</b> is the average cost per piece.
        </p>
      </Card>
    </>
  );
}
