import Link from "next/link";
import { MasterFormDialog } from "@/components/MasterFormDialog";
import { MasterRowDelete } from "@/components/MasterRowDelete";
import { Badge, Card, customerLedgerHref, Empty, PageHeader, Summary } from "@/components/ui";
import { fmtMoney } from "@/lib/docs-meta";
import { formOptions, mastersList } from "@/server/queries";

type Row = Record<string, unknown>;
type SP = Record<string, string | string[] | undefined>;

const BASE = "/masters/customers";
const PAGE_SIZE = 50;
const n = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

const SHOWS = {
  credit: "Buy on credit",
  owes: "Owe you money",
  overdue: "Overdue",
  over: "Over credit limit",
  cash: "Cash only",
  blocked: "Blocked",
} as const;
type Show = keyof typeof SHOWS;

const SORTS = {
  name: "Name (A–Z)",
  balance: "Balance (highest first)",
  overdue: "Most overdue first",
  recent: "Last sale (newest first)",
  new: "Newest added",
} as const;
type Sort = keyof typeof SORTS;

/** DB row (snake_case) → form values (camelCase). */
function toForm(r: Row): Row {
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), v ?? ""]));
}

/** Distinct customer types in use, most used first. */
function typesInUse(rows: Row[]) {
  const count = new Map<string, number>();
  for (const r of rows) if (r.customer_type) count.set(s(r.customer_type), (count.get(s(r.customer_type)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

/** "2026-12-05" → "5 Dec 2026" */
function fmtDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}

const limitOf = (r: Row) => (r.credit_limit === null || r.credit_limit === "" || r.credit_limit === undefined ? null : n(r.credit_limit));
const isOver = (r: Row) => {
  const lim = limitOf(r);
  return lim !== null && n(r.balance) > lim;
};
const matchShow = (r: Row, show: Show) => {
  switch (show) {
    case "credit":
      // Allowed to buy on credit: any limit above 0, or no limit at all (not cash only, not blocked).
      return limitOf(r) !== 0 && !r.blocked;
    case "owes":
      return n(r.balance) > 0;
    case "overdue":
      return n(r.overdue) > 0;
    case "over":
      return isOver(r);
    case "cash":
      return limitOf(r) === 0;
    case "blocked":
      return Boolean(r.blocked);
  }
};

export async function CustomersSetup({ sp }: { sp: SP }) {
  const [rows, opts] = await Promise.all([mastersList("customers"), formOptions()]);

  // ───── filters from the URL ─────
  const q = one(sp.q);
  const type = one(sp.type);
  const area = one(sp.area);
  const rep = one(sp.rep);
  const show = (one(sp.show) in SHOWS ? one(sp.show) : "") as Show | "";
  const sort = (one(sp.sort) in SORTS ? one(sp.sort) : "name") as Sort;
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const editId = Number(one(sp.edit)) || null;
  const adding = one(sp.new) === "1";

  /** Current URL with some params changed ("" / null removes). Filters reset paging unless `page` is given. */
  const href = (patch: Record<string, string | number | null>) => {
    const u = new URLSearchParams();
    const cur: Record<string, string> = { q, type, area, rep, show, sort: sort === "name" ? "" : sort, page: page > 1 ? String(page) : "" };
    if (!("page" in patch)) cur.page = "";
    for (const [k, v] of Object.entries({ ...cur, ...patch })) if (v !== null && v !== "") u.set(k, String(v));
    const qs = u.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  };
  const listHref = href({ page: page > 1 ? page : null }); // where popups return to

  const needle = q.toLowerCase();
  const digits = q.replace(/\D/g, "");
  const base = rows.filter(
    (r) =>
      (!needle ||
        [r.name, r.owner_name, r.address, r.phone].some((v) => s(v).toLowerCase().includes(needle)) ||
        (digits.length >= 3 && s(r.phone).replace(/\D/g, "").includes(digits))) &&
      (!type || s(r.customer_type).toLowerCase() === type.toLowerCase()) &&
      (!area || (area === "none" ? !r.territory_id : s(r.territory_id) === area)) &&
      (!rep || (rep === "none" ? !r.salesperson_id : s(r.salesperson_id) === rep)),
  );
  const filtered = show ? base.filter((r) => matchShow(r, show)) : base;
  const sorted = [...filtered].sort((a, b) => {
    switch (sort) {
      case "balance":
        return n(b.balance) - n(a.balance);
      case "overdue":
        return n(b.days_late) - n(a.days_late) || n(b.overdue) - n(a.overdue);
      case "recent":
        return s(b.last_sale).localeCompare(s(a.last_sale));
      case "new":
        return n(b.id) - n(a.id);
      default:
        return s(a.name).localeCompare(s(b.name));
    }
  });
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const cur = Math.min(page, pages);
  const shown = sorted.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE);

  // Cards count within the search / type / area / salesperson filters, so they always add up to what you see.
  const count = (k: Show) => base.filter((r) => matchShow(r, k));
  const owes = count("owes");
  const overdue = count("overdue");
  const over = count("over");
  const blocked = count("blocked");
  const totalOwed = owes.reduce((t, r) => t + n(r.balance), 0);
  const totalOverdue = overdue.reduce((t, r) => t + n(r.overdue), 0);

  const types = typesInUse(rows);
  const editing = editId ? rows.find((r) => n(r.id) === editId) : null;
  const anyFilter = Boolean(q || type || area || rep || show);

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="Shops you sell to. Search, filter, and open any shop's credit ledger."
        actions={
          <Link className="btn-primary" href={href({ new: 1, page: page > 1 ? page : null })} scroll={false}>
            + Add customer
          </Link>
        }
      />

      {/* ───── Summary cards (click = filter) ───── */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Summary label="Customers" value={base.length.toLocaleString("en-PK")} hint={anyFilter && base.length !== rows.length ? `of ${rows.length} in total` : "All shops"} href={href({ show: null })} active={!show} />
        <Summary
          label="Owe you money"
          value={fmtMoney(totalOwed)}
          hint={`${owes.length} shop${owes.length === 1 ? "" : "s"}`}
          href={href({ show: show === "owes" ? null : "owes" })}
          active={show === "owes"}
        />
        <Summary
          label="Overdue"
          value={fmtMoney(totalOverdue)}
          hint={overdue.length ? `${overdue.length} shop${overdue.length === 1 ? "" : "s"} past due date` : "Nothing overdue"}
          tone={overdue.length ? "red" : "green"}
          href={href({ show: show === "overdue" ? null : "overdue" })}
          active={show === "overdue"}
        />
        <Summary
          label="Over credit limit"
          value={over.length}
          hint={over.length ? "New credit sales are stopped" : "All within limit"}
          tone={over.length ? "amber" : undefined}
          href={href({ show: show === "over" ? null : "over" })}
          active={show === "over"}
        />
        <Summary
          label="Blocked"
          value={blocked.length}
          hint="Can't buy until unblocked"
          tone={blocked.length ? "red" : undefined}
          href={href({ show: show === "blocked" ? null : "blocked" })}
          active={show === "blocked"}
        />
      </div>

      <Card>
        {/* ───── Search + filters ───── */}
        <form method="get" action={BASE} className="grid gap-3 border-b border-slate-200 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[minmax(220px,2fr)_repeat(4,minmax(130px,1fr))_auto]">
          {show && <input type="hidden" name="show" value={show} />}
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Search</span>
            <input type="search" name="q" defaultValue={q} placeholder="Shop, owner, phone or address…" className="input py-1.5" />
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Type</span>
            <select name="type" defaultValue={type} className="input py-1.5">
              <option value="">All types</option>
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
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
              {Object.entries(SORTS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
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

        {/* Status chips: quick one-click filters */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-3 py-2 text-xs">
          <span className="mr-1 text-slate-500">Show:</span>
          {[["", "All"] as const, ...Object.entries(SHOWS)].map(([k, label]) => {
            const on = show === k;
            return (
              <Link
                key={k || "all"}
                href={href({ show: k || null })}
                scroll={false}
                className={`rounded-full px-2.5 py-1 font-medium ${on ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
              >
                {label}
              </Link>
            );
          })}
          <span className="ml-auto text-slate-500">
            {sorted.length === 0 ? "No customers" : `Showing ${(cur - 1) * PAGE_SIZE + 1}–${Math.min(cur * PAGE_SIZE, sorted.length)} of ${sorted.length}`}
          </span>
        </div>

        {/* ───── List ───── */}
        {rows.length === 0 ? (
          <Empty>
            No customers yet.{" "}
            <Link className="text-sky-700 hover:underline" href={href({ new: 1 })} scroll={false}>
              Add your first shop
            </Link>
            .
          </Empty>
        ) : shown.length === 0 ? (
          <Empty>
            No customer matches these filters.{" "}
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
                  <th>Type</th>
                  <th>Area · Salesperson</th>
                  <th className="num">Credit</th>
                  <th className="num">Balance</th>
                  <th>Last sale</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const id = n(r.id);
                  const lim = limitOf(r);
                  const bal = n(r.balance);
                  const used = lim && lim > 0 ? Math.min(100, Math.max(0, (bal / lim) * 100)) : 0;
                  return (
                    <tr key={id} className={id === editId ? "bg-sky-50" : "hover:bg-slate-50"}>
                      <td className="min-w-52">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link className="font-medium text-sky-700 hover:underline" href={`/customers/${id}`}>
                            {s(r.name)}
                          </Link>
                          {Boolean(r.blocked) && <Badge label="Blocked" tone="red" />}
                          {Boolean(r.credit_override) && <Badge label="Limit override" tone="blue" />}
                        </div>
                        <div className="text-xs text-slate-500">
                          {[r.owner_name, r.phone].filter(Boolean).map(s).join(" · ") || <span className="text-slate-300">No contact</span>}
                        </div>
                        {Boolean(r.address) && <div className="max-w-64 truncate text-xs text-slate-400" title={s(r.address)}>{s(r.address)}</div>}
                      </td>
                      <td>{r.customer_type ? <Badge label={s(r.customer_type)} tone="gray" /> : <span className="text-slate-300">—</span>}</td>
                      <td className="whitespace-nowrap">
                        <div>{s(r.territory) || <span className="text-slate-300">No area</span>}</div>
                        <div className="text-xs text-slate-500">{s(r.salesperson) || "Not assigned"}</div>
                      </td>
                      <td className="num whitespace-nowrap">
                        {lim === null ? (
                          <span className="text-slate-500">No limit</span>
                        ) : lim === 0 ? (
                          <Badge label="Cash only" tone="amber" />
                        ) : (
                          <>
                            <div>{fmtMoney(lim)}</div>
                            <div className="ml-auto mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-slate-100" title={`${used.toFixed(0)}% used`}>
                              <div className={`h-full ${isOver(r) ? "bg-red-500" : used >= 80 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${used}%` }} />
                            </div>
                          </>
                        )}
                        <div className="text-xs text-slate-500">{n(r.credit_days) ? `${n(r.credit_days)} days to pay` : "Pay on delivery"}</div>
                      </td>
                      <td className="num whitespace-nowrap">
                        <Link
                          className={`font-medium hover:underline ${bal > 0 ? (isOver(r) ? "text-red-700" : "text-slate-900") : "text-slate-400"}`}
                          href={customerLedgerHref(id)}
                          title="Open credit ledger"
                        >
                          {fmtMoney(bal)}
                        </Link>
                        {n(r.overdue) > 0 ? (
                          <div className="text-xs font-medium text-red-600">
                            {fmtMoney(n(r.overdue))} overdue · {n(r.days_late)}d
                          </div>
                        ) : bal < 0 ? (
                          <div className="text-xs text-emerald-700">advance</div>
                        ) : isOver(r) ? (
                          <div className="text-xs font-medium text-red-600">over limit</div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap text-slate-600">{r.last_sale ? fmtDate(s(r.last_sale)) : <span className="text-slate-300">Never</span>}</td>
                      <td className="whitespace-nowrap text-right">
                        <span className="inline-flex items-center gap-1">
                          <Link className="rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50" href={customerLedgerHref(id)}>
                            Ledger
                          </Link>
                          <Link className="rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50" href={href({ edit: id, page: cur > 1 ? cur : null })} scroll={false}>
                            Edit
                          </Link>
                          <MasterRowDelete kind="customers" id={id} name={s(r.name)} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-sm">
            {cur > 1 ? (
              <Link className="btn" href={href({ page: cur - 1 })}>
                ← Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="text-slate-500">
              Page {cur} of {pages}
            </span>
            {cur < pages ? (
              <Link className="btn" href={href({ page: cur + 1 })}>
                Next →
              </Link>
            ) : (
              <span />
            )}
          </div>
        )}
      </Card>

      {/* ───── Add / edit popup (opened from the URL) ───── */}
      {(adding || editing) && (
        <MasterFormDialog
          key={editing ? `edit-${editId}` : "new"}
          title={editing ? `Edit ${s(editing.name)}` : "Add customer"}
          subtitle={editing ? "Change the shop's details or credit terms." : "Fields marked * are required."}
          closeHref={listHref}
          kind="customers"
          editId={editing ? editId : null}
          initial={editing ? toForm(editing) : null}
          territories={opts.territories}
          salespersons={opts.salespersons}
          customerTypes={types}
        />
      )}
    </>
  );
}
