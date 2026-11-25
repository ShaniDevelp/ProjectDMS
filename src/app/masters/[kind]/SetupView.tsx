import Link from "next/link";
import type { ReactNode } from "react";
import { MasterFormDialog } from "@/components/MasterFormDialog";
import { MasterRowDelete } from "@/components/MasterRowDelete";
import { Card, Empty, PageHeader, Summary } from "@/components/ui";
import type { MasterKind } from "@/lib/docs-meta";

export type Row = Record<string, unknown>;
type SP = Record<string, string | string[] | undefined>;
type Opt = { id: number; name: string };

/** One Setup list (Items, Suppliers, …): what to search, filter, sort, count and show. */
export type SetupConfig = {
  kind: MasterKind;
  title: string;
  subtitle: string;
  /** "item" → "+ Add item", "Edit Biscuit", "No item matches…" */
  singular: string;
  searchPlaceholder: string;
  /** Values the search box looks in. */
  search: (r: Row) => unknown[];
  /** Extra dropdown filters (e.g. "Part of" for areas). */
  selects?: { param: string; label: string; all: string; options: { value: string; label: string }[]; match: (r: Row, v: string) => boolean }[];
  /** Quick status chips. */
  shows: Record<string, { label: string; match: (r: Row) => boolean }>;
  /** Sort options; the first one is the default. */
  sorts: Record<string, { label: string; cmp: (a: Row, b: Row) => number }>;
  /** Summary cards, worked out from the rows that match search + dropdowns. `show` makes a card a filter. */
  cards: (rows: Row[]) => { label: string; value: ReactNode; hint?: ReactNode; tone?: "amber" | "red" | "green"; show?: string }[];
  columns: { h: string; num?: boolean; cell: (r: Row) => ReactNode }[];
  /** Extra row links shown before Edit / Delete. */
  actions?: (r: Row) => { label: string; href: string }[];
  /** Row tint, e.g. inactive rows greyed out. */
  muted?: (r: Row) => boolean;
};

const PAGE_SIZE = 50;
export const n = (v: unknown) => Number(v ?? 0);
export const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

/** DB row (snake_case) → form values (camelCase). */
function toForm(r: Row): Row {
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), v ?? ""]));
}

/** "2026-12-05" → "5 Dec 2026" */
export function fmtDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}

export const plural = (k: number, word: string) => `${k.toLocaleString("en-PK")} ${word}${k === 1 ? "" : "s"}`;

export function SetupView({
  config: c,
  rows,
  sp,
  territories,
  salespersons,
}: {
  config: SetupConfig;
  rows: Row[];
  sp: SP;
  territories: Opt[];
  salespersons: Opt[];
}) {
  const base = `/masters/${c.kind}`;
  const sortKeys = Object.keys(c.sorts);

  // ───── filters from the URL ─────
  const q = one(sp.q);
  const show = one(sp.show) in c.shows ? one(sp.show) : "";
  const sort = one(sp.sort) in c.sorts ? one(sp.sort) : sortKeys[0];
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const sel = Object.fromEntries((c.selects ?? []).map((x) => [x.param, one(sp[x.param])]));
  const editId = Number(one(sp.edit)) || null;
  const adding = one(sp.new) === "1";

  /** Current URL with some params changed ("" / null removes). Changing a filter resets paging unless `page` is given. */
  const href = (patch: Record<string, string | number | null>) => {
    const cur: Record<string, string> = { q, ...sel, show, sort: sort === sortKeys[0] ? "" : sort, page: "" };
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...cur, ...patch })) if (v !== null && v !== "") u.set(k, String(v));
    const qs = u.toString();
    return qs ? `${base}?${qs}` : base;
  };

  const needle = q.toLowerCase();
  const digits = q.replace(/\D/g, "");
  const matched = rows.filter(
    (r) =>
      (!needle ||
        c.search(r).some((v) => s(v).toLowerCase().includes(needle)) ||
        (digits.length >= 3 && c.search(r).some((v) => s(v).replace(/\D/g, "").includes(digits)))) &&
      (c.selects ?? []).every((x) => !sel[x.param] || x.match(r, sel[x.param])),
  );
  const filtered = show ? matched.filter(c.shows[show].match) : matched;
  const sorted = [...filtered].sort(c.sorts[sort].cmp);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const cur = Math.min(page, pages);
  const shown = sorted.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE);
  const listHref = href({ page: cur > 1 ? cur : null });
  const cards = c.cards(matched);
  const anyFilter = Boolean(q || show || Object.values(sel).some(Boolean));
  const editing = editId ? rows.find((r) => n(r.id) === editId) : null;
  const selectCols = (c.selects ?? []).length;

  return (
    <>
      <PageHeader
        title={c.title}
        subtitle={c.subtitle}
        actions={
          <Link className="btn-primary" href={href({ new: 1, page: cur > 1 ? cur : null })} scroll={false}>
            + Add {c.singular}
          </Link>
        }
      />

      {/* ───── Summary cards (click = filter) ───── */}
      <div className={`mb-4 grid gap-3 sm:grid-cols-2 ${cards.length >= 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
        {cards.map((k) => (
          <Summary
            key={k.label}
            label={k.label}
            value={k.value}
            hint={k.hint}
            tone={k.tone}
            href={k.show === undefined ? undefined : href({ show: k.show && show !== k.show ? k.show : null })}
            active={k.show !== undefined && (k.show ? show === k.show : !show)}
          />
        ))}
      </div>

      <Card>
        {/* ───── Search + filters ───── */}
        <form
          method="get"
          action={base}
          className="grid gap-3 border-b border-slate-200 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[minmax(220px,2fr)_repeat(var(--cols),minmax(140px,1fr))_auto]"
          style={{ "--cols": selectCols + 1 } as React.CSSProperties}
        >
          {show && <input type="hidden" name="show" value={show} />}
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Search</span>
            <input type="search" name="q" defaultValue={q} placeholder={c.searchPlaceholder} className="input py-1.5" />
          </label>
          {(c.selects ?? []).map((x) => (
            <label key={x.param} className="grid gap-1">
              <span className="text-xs text-slate-500">{x.label}</span>
              <select name={x.param} defaultValue={sel[x.param]} className="input py-1.5">
                <option value="">{x.all}</option>
                {x.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Sort by</span>
            <select name="sort" defaultValue={sort} className="input py-1.5">
              {Object.entries(c.sorts).map(([k, x]) => (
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
              <Link className="pb-2 text-sky-700 hover:underline" href={base}>
                Clear
              </Link>
            )}
          </div>
        </form>

        {/* Status chips */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-3 py-2 text-xs">
          <span className="mr-1 text-slate-500">Show:</span>
          {[["", "All"] as const, ...Object.entries(c.shows).map(([k, x]) => [k, x.label] as const)].map(([k, label]) => (
            <Link
              key={k || "all"}
              href={href({ show: k || null })}
              scroll={false}
              className={`rounded-full px-2.5 py-1 font-medium ${show === k ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {label}
            </Link>
          ))}
          <span className="ml-auto text-slate-500">
            {sorted.length === 0 ? "Nothing to show" : `Showing ${(cur - 1) * PAGE_SIZE + 1}–${Math.min(cur * PAGE_SIZE, sorted.length)} of ${sorted.length}`}
          </span>
        </div>

        {/* ───── List ───── */}
        {rows.length === 0 ? (
          <Empty>
            Nothing here yet.{" "}
            <Link className="text-sky-700 hover:underline" href={href({ new: 1 })} scroll={false}>
              Add the first {c.singular}
            </Link>
            .
          </Empty>
        ) : shown.length === 0 ? (
          <Empty>
            No {c.singular} matches these filters.{" "}
            <Link className="text-sky-700 hover:underline" href={base}>
              Clear filters
            </Link>
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  {c.columns.map((col) => (
                    <th key={col.h} className={col.num ? "num" : ""}>
                      {col.h}
                    </th>
                  ))}
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const id = n(r.id);
                  return (
                    <tr key={id} className={`${id === editId ? "bg-sky-50" : "hover:bg-slate-50"} ${c.muted?.(r) ? "text-slate-400" : ""}`}>
                      {c.columns.map((col) => (
                        <td key={col.h} className={col.num ? "num whitespace-nowrap" : ""}>
                          {col.cell(r)}
                        </td>
                      ))}
                      <td className="whitespace-nowrap text-right">
                        <span className="inline-flex items-center gap-1">
                          {(c.actions?.(r) ?? []).map((a) => (
                            <Link key={a.label} className="rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50" href={a.href}>
                              {a.label}
                            </Link>
                          ))}
                          <Link className="rounded-md px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50" href={href({ edit: id, page: cur > 1 ? cur : null })} scroll={false}>
                            Edit
                          </Link>
                          <MasterRowDelete kind={c.kind} id={id} name={s(r.name)} />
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
          title={editing ? `Edit ${s(editing.name)}` : `Add ${c.singular}`}
          subtitle={editing ? "Change the details and save." : "Fields marked * are required."}
          closeHref={listHref}
          kind={c.kind}
          editId={editing ? editId : null}
          initial={editing ? toForm(editing) : null}
          territories={territories}
          salespersons={salespersons}
        />
      )}
    </>
  );
}
