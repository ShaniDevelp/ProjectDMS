import {
  InboxIcon,
  PlusIcon,
  SearchIcon,
  SearchXIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { AutoFilterForm } from "@/components/AutoFilterForm";
import type { ReactNode } from "react";
import { DialogLink } from "@/components/DialogLink";
import { MasterDialogHost } from "@/components/MasterDialogHost";
import { MasterRowActions } from "@/components/MasterRowDelete";
import {
  Card,
  Chips,
  Empty,
  PageHeader,
  Pager,
  Summary,
} from "@/components/ui";
import { buttonVariants } from "@/components/ui/button";
import type { MasterKind } from "@/lib/docs-meta";
import { GroupedTable } from "./GroupRows";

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
  selects?: {
    param: string;
    label: string;
    all: string;
    options: { value: string; label: string }[];
    match: (r: Row, v: string) => boolean;
  }[];
  /** Quick status chips. */
  shows: Record<string, { label: string; match: (r: Row) => boolean }>;
  /** Sort options; the first one is the default. */
  sorts: Record<string, { label: string; cmp: (a: Row, b: Row) => number }>;
  /** Summary cards, worked out from the rows that match search + dropdowns. `show` makes a card a filter. */
  cards: (
    rows: Row[],
  ) => {
    label: string;
    value: ReactNode;
    hint?: ReactNode;
    tone?: "amber" | "red" | "green";
    show?: string;
  }[];
  columns: { h: string; num?: boolean; cell: (r: Row) => ReactNode }[];
  /** Extra row links shown before Edit / Delete. */
  actions?: (r: Row) => { label: string; href: string }[];
  /** Row tint, e.g. inactive rows greyed out. */
  muted?: (r: Row) => boolean;
  /** Show rows under group headings (e.g. items by supplier). `last` = the group that goes at the end. */
  group?: {
    of: (r: Row) => string;
    last?: string;
    meta?: (rows: Row[]) => ReactNode;
  };
};

const PAGE_SIZE = 50;
export const n = (v: unknown) => Number(v ?? 0);
export const s = (v: unknown) =>
  v === null || v === undefined ? "" : String(v);
const one = (v: string | string[] | undefined) =>
  typeof v === "string" ? v.trim() : "";

/** Grid classes for the search + filter bar at the top of a Setup list card. */
export const FILTER_BAR =
  "grid gap-3 border-b bg-muted/30 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3";

/** Small caption + control, used in the filter bar. */
export function FilterField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/** Search box (`name="q"`) with a magnifier icon. */
export function SearchField({
  defaultValue,
  placeholder,
}: {
  defaultValue: string;
  placeholder: string;
}) {
  return (
    <FilterField label="Search">
      <span className="relative block">
        <SearchIcon
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          type="search"
          name="q"
          defaultValue={defaultValue}
          placeholder={placeholder}
          className="input pl-8"
        />
      </span>
    </FilterField>
  );
}

/** Apply (submit) + optional Clear link. */
/** Filters apply as you pick them; this only offers a way back to everything. */
export function FilterButtons({ clearHref }: { clearHref: string | null }) {
  return (
    <div className="flex items-end gap-2">
      {clearHref && (
        <Link
          className={buttonVariants({
            variant: "ghost",
            className: "text-muted-foreground",
          })}
          href={clearHref}
        >
          <XIcon />
          Clear
        </Link>
      )}
    </div>
  );
}

/** Empty-state icons for a list card. */
export const EmptyIcon = ({ filtered }: { filtered?: boolean }) =>
  filtered ? (
    <SearchXIcon
      className="mx-auto mb-2 size-8 text-muted-foreground/50"
      aria-hidden
    />
  ) : (
    <InboxIcon
      className="mx-auto mb-2 size-8 text-muted-foreground/50"
      aria-hidden
    />
  );

/** DB row (snake_case) → form values (camelCase). */
export function toForm(r: Row): Row {
  return Object.fromEntries(
    Object.entries(r).map(([k, v]) => [
      k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
      v ?? "",
    ]),
  );
}

/** "2026-12-05" → "5 Dec 2026" */
export function fmtDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}

/** Rows split under headings (A–Z, `last` at the end), keeping their order inside each group; one unnamed group when not grouped. */
function groupsOf(
  rows: Row[],
  g: SetupConfig["group"],
): { label: string | null; rows: Row[] }[] {
  if (!g) return [{ label: null, rows }];
  const by = new Map<string, Row[]>();
  for (const r of rows) {
    const k = g.of(r);
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  return [...by.entries()]
    .sort(([a], [b]) =>
      a === g.last ? 1 : b === g.last ? -1 : a.localeCompare(b),
    )
    .map(([label, rows]) => ({ label, rows }));
}

export const plural = (k: number, word: string) =>
  `${k.toLocaleString("en-PK")} ${word}${k === 1 ? "" : "s"}`;

export function SetupView({
  config: c,
  rows,
  sp,
  territories,
  salespersons,
  suppliers,
}: {
  config: SetupConfig;
  rows: Row[];
  sp: SP;
  territories: Opt[];
  salespersons: Opt[];
  suppliers?: Opt[];
}) {
  const base = `/masters/${c.kind}`;
  const sortKeys = Object.keys(c.sorts);

  // ───── filters from the URL ─────
  const q = one(sp.q);
  const show = one(sp.show) in c.shows ? one(sp.show) : "";
  const sort = one(sp.sort) in c.sorts ? one(sp.sort) : sortKeys[0];
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const sel = Object.fromEntries(
    (c.selects ?? []).map((x) => [x.param, one(sp[x.param])]),
  );
  const editId = Number(one(sp.edit)) || null;

  /** Current URL with some params changed ("" / null removes). Changing a filter resets paging unless `page` is given. */
  const href = (patch: Record<string, string | number | null>) => {
    const cur: Record<string, string> = {
      q,
      ...sel,
      show,
      sort: sort === sortKeys[0] ? "" : sort,
      page: "",
    };
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...cur, ...patch }))
      if (v !== null && v !== "") u.set(k, String(v));
    const qs = u.toString();
    return qs ? `${base}?${qs}` : base;
  };

  const needle = q.toLowerCase();
  const digits = q.replace(/\D/g, "");
  const matched = rows.filter(
    (r) =>
      (!needle ||
        c.search(r).some((v) => s(v).toLowerCase().includes(needle)) ||
        (digits.length >= 3 &&
          c.search(r).some((v) => s(v).replace(/\D/g, "").includes(digits)))) &&
      (c.selects ?? []).every((x) => !sel[x.param] || x.match(r, sel[x.param])),
  );
  const filtered = show ? matched.filter(c.shows[show].match) : matched;
  const sorted = [...filtered].sort(c.sorts[sort].cmp);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const cur = Math.min(page, pages);
  const shown = sorted.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE);
  const cards = c.cards(matched);
  const anyFilter = Boolean(q || show || Object.values(sel).some(Boolean));
  const selectCols = (c.selects ?? []).length;

  return (
    <>
      <PageHeader
        title={c.title}
        subtitle={c.subtitle}
        actions={
          <DialogLink
            className="btn-primary"
            href={href({ new: 1, page: cur > 1 ? cur : null })}
          >
            <PlusIcon className="size-4" />
            Add {c.singular}
          </DialogLink>
        }
      />

      {/* ───── Summary cards (click = filter) ───── */}
      <div
        className={`mb-4 grid gap-3 sm:grid-cols-2 ${cards.length >= 5 ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}
      >
        {cards.map((k) => (
          <Summary
            key={k.label}
            label={k.label}
            value={k.value}
            hint={k.hint}
            tone={k.tone}
            href={
              k.show === undefined
                ? undefined
                : href({ show: k.show && show !== k.show ? k.show : null })
            }
            active={k.show !== undefined && (k.show ? show === k.show : !show)}
          />
        ))}
      </div>

      <Card>
        {/* ───── Search + filters ───── */}
        <AutoFilterForm
          action={base}
          className={`${FILTER_BAR} 2xl:grid-cols-[minmax(220px,2fr)_repeat(var(--cols),minmax(140px,1fr))_auto]`}
          style={{ "--cols": selectCols + 1 } as React.CSSProperties}
        >
          {show && <input type="hidden" name="show" value={show} />}
          <SearchField defaultValue={q} placeholder={c.searchPlaceholder} />
          {(c.selects ?? []).map((x) => (
            <FilterField key={x.param} label={x.label}>
              <select
                name={x.param}
                defaultValue={sel[x.param]}
                className="input"
              >
                <option value="">{x.all}</option>
                {x.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </FilterField>
          ))}
          <FilterField label="Sort by">
            <select name="sort" defaultValue={sort} className="input">
              {Object.entries(c.sorts).map(([k, x]) => (
                <option key={k} value={k}>
                  {x.label}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterButtons clearHref={anyFilter ? base : null} />
        </AutoFilterForm>

        {/* Status chips */}
        <Chips
          items={[
            ["", "All"] as const,
            ...Object.entries(c.shows).map(([k, x]) => [k, x.label] as const),
          ].map(([k, label]) => ({
            key: k || "all",
            label,
            href: href({ show: k || null }),
            active: show === k,
          }))}
          right={
            sorted.length === 0
              ? "Nothing to show"
              : `Showing ${(cur - 1) * PAGE_SIZE + 1}–${Math.min(cur * PAGE_SIZE, sorted.length)} of ${sorted.length}`
          }
        />

        {/* ───── List ───── */}
        {rows.length === 0 ? (
          <Empty>
            <EmptyIcon />
            Nothing here yet.{" "}
            <DialogLink
              className="font-medium text-sky-700 hover:underline"
              href={href({ new: 1 })}
            >
              Add the first {c.singular}
            </DialogLink>
            .
          </Empty>
        ) : shown.length === 0 ? (
          <Empty>
            <EmptyIcon filtered />
            No {c.singular} matches these filters.{" "}
            <Link
              className="font-medium text-sky-700 hover:underline"
              href={base}
            >
              Clear filters
            </Link>
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            {(() => {
              const head = c.columns.map((col) => (
                <th key={col.h} className={col.num ? "num" : ""}>
                  {col.h}
                </th>
              ));
              const bodyOf = (rs: Row[]) =>
                rs.map((r) => {
                  const id = n(r.id);
                  return (
                    <tr
                      key={id}
                      className={`transition-colors ${id === editId ? "bg-sky-50" : "hover:bg-muted/50"} ${c.muted?.(r) ? "text-muted-foreground/70" : ""}`}
                    >
                      {c.columns.map((col) => (
                        <td
                          key={col.h}
                          className={col.num ? "num whitespace-nowrap" : ""}
                        >
                          {col.cell(r)}
                        </td>
                      ))}
                      <td className="whitespace-nowrap text-right">
                        <MasterRowActions
                          kind={c.kind}
                          id={id}
                          name={s(r.name)}
                          editHref={href({
                            edit: id,
                            page: cur > 1 ? cur : null,
                          })}
                          links={c.actions?.(r) ?? []}
                        />
                      </td>
                    </tr>
                  );
                });
              return c.group ? (
                <GroupedTable
                  head={head}
                  colSpan={c.columns.length + 1}
                  groups={groupsOf(shown, c.group).map((g) => ({
                    label: g.label ?? "",
                    count: g.rows.length,
                    meta: c.group?.meta?.(g.rows),
                    body: bodyOf(g.rows),
                  }))}
                />
              ) : (
                <table className="tbl">
                  <thead>
                    <tr>
                      {head}
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>{bodyOf(shown)}</tbody>
                </table>
              );
            })()}
          </div>
        )}

        <Pager page={cur} pages={pages} href={(p) => href({ page: p })} />
      </Card>

      {/* ───── Add / edit popup (?new=1 / ?edit=ID, opened on the client) ───── */}
      <MasterDialogHost
        rows={rows.map(toForm)}
        singular={c.singular}
        kind={c.kind}
        territories={territories}
        salespersons={salespersons}
        suppliers={suppliers}
      />
    </>
  );
}
