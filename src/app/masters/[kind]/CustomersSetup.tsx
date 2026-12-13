import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { AutoFilterForm } from "@/components/AutoFilterForm";
import { DialogLink } from "@/components/DialogLink";
import { MasterDialogHost } from "@/components/MasterDialogHost";
import { MasterRowActions } from "@/components/MasterRowDelete";
import { Badge, Card, Chips, customerLedgerHref, Empty, PageHeader, Pager, Summary } from "@/components/ui";
import { fmtMoney } from "@/lib/docs-meta";
import { formOptions, mastersList } from "@/server/queries";
import { EmptyIcon, FILTER_BAR, FilterButtons, FilterField, fmtDate, n, type Row, s, SearchField, toForm } from "./SetupView";

type SP = Record<string, string | string[] | undefined>;

const BASE = "/masters/customers";
const PAGE_SIZE = 50;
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

/** Distinct customer types in use, most used first. */
function typesInUse(rows: Row[]) {
  const count = new Map<string, number>();
  for (const r of rows) if (r.customer_type) count.set(s(r.customer_type), (count.get(s(r.customer_type)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([t]) => t);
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

  /** Current URL with some params changed ("" / null removes). Filters reset paging unless `page` is given. */
  const href = (patch: Record<string, string | number | null>) => {
    const u = new URLSearchParams();
    const cur: Record<string, string> = { q, type, area, rep, show, sort: sort === "name" ? "" : sort, page: page > 1 ? String(page) : "" };
    if (!("page" in patch)) cur.page = "";
    for (const [k, v] of Object.entries({ ...cur, ...patch })) if (v !== null && v !== "") u.set(k, String(v));
    const qs = u.toString();
    return qs ? `${BASE}?${qs}` : BASE;
  };

  const needle = q.toLowerCase();
  const digits = q.replace(/\D/g, "");
  const base = rows.filter(
    (r) =>
      (!needle ||
        [r.name, r.owner_name, r.address, r.phone].some((v) => s(v).toLowerCase().includes(needle)) ||
        (digits.length >= 3 && s(r.phone).replace(/\D/g, "").includes(digits))) &&
      (!type || s(r.customer_type).toLowerCase() === type.toLowerCase()) &&
      // A city also matches the shops in its sub-areas.
      (!area || (area === "none" ? !r.territory_id : s(r.territory_id) === area || s(r.territory_parent_id) === area)) &&
      (!rep || (rep === "none" ? !(r.rep_ids as number[] | null)?.length : ((r.rep_ids as number[] | null) ?? []).map(String).includes(rep))),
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
  const anyFilter = Boolean(q || type || area || rep || show);

  return (
    <>
      <PageHeader
        title="Customers"
        actions={
          <DialogLink className="btn-primary" href={href({ new: 1, page: page > 1 ? page : null })}>
            <PlusIcon className="size-4" />
            Add customer
          </DialogLink>
        }
      />

      {/* ───── Summary cards (click = filter) ───── */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Summary label="Customers" value={base.length.toLocaleString("en-PK")} hint={anyFilter && base.length !== rows.length ? `of ${rows.length} in total` : undefined} href={href({ show: null })} active={!show} />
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
          tone={over.length ? "amber" : undefined}
          href={href({ show: show === "over" ? null : "over" })}
          active={show === "over"}
        />
        <Summary
          label="Blocked"
          value={blocked.length}
          tone={blocked.length ? "red" : undefined}
          href={href({ show: show === "blocked" ? null : "blocked" })}
          active={show === "blocked"}
        />
      </div>

      <Card>
        {/* ───── Search + filters ───── */}
        <AutoFilterForm action={BASE} className={`${FILTER_BAR} 2xl:grid-cols-[minmax(220px,2fr)_repeat(4,minmax(130px,1fr))_auto]`}>
          {show && <input type="hidden" name="show" value={show} />}
          <SearchField defaultValue={q} placeholder="Shop, owner, phone or address…" />
          <FilterField label="Type">
            <select name="type" defaultValue={type} className="input">
              <option value="">All types</option>
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </FilterField>
          <FilterField label="Area">
            <select name="area" defaultValue={area} className="input">
              <option value="">All areas</option>
              {opts.territories
                .filter((t) => !t.parent_id)
                .flatMap((c) => [c, ...opts.territories.filter((t) => t.parent_id === c.id)])
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.parent_id ? `\u00a0\u00a0\u00a0${t.name}` : `${t.name} (whole main area)`}
                  </option>
                ))}
              <option value="none">— No area —</option>
            </select>
          </FilterField>
          <FilterField label="Salesperson">
            <select name="rep" defaultValue={rep} className="input">
              <option value="">All salespeople</option>
              {opts.salespersons.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value="none">— Nobody covers it —</option>
            </select>
          </FilterField>
          <FilterField label="Sort by">
            <select name="sort" defaultValue={sort} className="input">
              {Object.entries(SORTS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterButtons clearHref={anyFilter ? BASE : null} />
        </AutoFilterForm>

        {/* Status chips: quick one-click filters */}
        <Chips
          items={[["", "All"] as const, ...Object.entries(SHOWS)].map(([k, label]) => ({
            key: k || "all",
            label,
            href: href({ show: k || null }),
            active: show === k,
          }))}
          right={sorted.length === 0 ? "No customers" : `Showing ${(cur - 1) * PAGE_SIZE + 1}–${Math.min(cur * PAGE_SIZE, sorted.length)} of ${sorted.length}`}
        />

        {/* ───── List ───── */}
        {rows.length === 0 ? (
          <Empty>
            <EmptyIcon />
            No customers yet.{" "}
            <DialogLink className="font-medium text-sky-700 hover:underline" href={href({ new: 1 })}>
              Add your first shop
            </DialogLink>
            .
          </Empty>
        ) : shown.length === 0 ? (
          <Empty>
            <EmptyIcon filtered />
            No customer matches these filters.{" "}
            <Link className="font-medium text-sky-700 hover:underline" href={BASE}>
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
                    <tr key={id} className={id === editId ? "bg-sky-50" : "hover:bg-muted/50"}>
                      <td className="min-w-52">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link className="font-medium text-sky-700 hover:underline" href={`/customers/${id}`}>
                            {s(r.name)}
                          </Link>
                          {Boolean(r.blocked) && <Badge label="Blocked" tone="red" />}
                          {Boolean(r.credit_override) && <Badge label="Limit override" tone="blue" />}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {[r.owner_name, r.phone].filter(Boolean).map(s).join(" · ") || <span className="text-muted-foreground/50">No contact</span>}
                        </div>
                        {Boolean(r.address) && <div className="max-w-64 truncate text-xs text-muted-foreground/80" title={s(r.address)}>{s(r.address)}</div>}
                      </td>
                      <td>{r.customer_type ? <Badge label={s(r.customer_type)} tone="gray" /> : <span className="text-muted-foreground/50">—</span>}</td>
                      <td className="whitespace-nowrap">
                        <div>
                          {r.territory ? (
                            <>
                              {s(r.territory)}
                              {Boolean(r.city) && <span className="text-xs text-muted-foreground"> · {s(r.city)}</span>}
                            </>
                          ) : (
                            <span className="text-muted-foreground/50">No area</span>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">{s(r.salesperson) || "No salesperson covers it"}</div>
                      </td>
                      <td className="num whitespace-nowrap">
                        {lim === null ? (
                          <span className="text-muted-foreground">No limit</span>
                        ) : lim === 0 ? (
                          <Badge label="Cash only" tone="amber" />
                        ) : (
                          <>
                            <div>{fmtMoney(lim)}</div>
                            <div className="ml-auto mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-muted" title={`${used.toFixed(0)}% used`}>
                              <div className={`h-full ${isOver(r) ? "bg-red-500" : used >= 80 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${used}%` }} />
                            </div>
                          </>
                        )}
                        <div className="text-xs text-muted-foreground">{n(r.credit_days) ? `${n(r.credit_days)} days to pay` : "Pay on delivery"}</div>
                      </td>
                      <td className="num whitespace-nowrap">
                        <Link
                          className={`font-medium hover:underline ${bal > 0 ? (isOver(r) ? "text-red-700" : "text-foreground") : "text-muted-foreground/80"}`}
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
                      <td className="whitespace-nowrap text-muted-foreground">{r.last_sale ? fmtDate(s(r.last_sale)) : <span className="text-muted-foreground/50">Never</span>}</td>
                      <td className="whitespace-nowrap text-right">
                        <MasterRowActions
                          kind="customers"
                          id={id}
                          name={s(r.name)}
                          editHref={href({ edit: id, page: cur > 1 ? cur : null })}
                          links={[{ label: "Ledger", href: customerLedgerHref(id) }]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <Pager page={cur} pages={pages} href={(p) => href({ page: p })} />
      </Card>

      {/* ───── Add / edit popup (?new=1 / ?edit=ID, opened on the client) ───── */}
      <MasterDialogHost
        rows={rows.map(toForm)}
        singular="customer"
        kind="customers"
        territories={opts.territories}
        salespersons={opts.salespersons}
        customerTypes={types}
      />
    </>
  );
}
