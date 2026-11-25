import Link from "next/link";
import type { ReactNode } from "react";
import { fmtMoney } from "@/lib/docs-meta";

const TONES = {
  gray: "bg-slate-100 text-slate-700",
  blue: "bg-sky-100 text-sky-800",
  amber: "bg-amber-100 text-amber-800",
  green: "bg-emerald-100 text-emerald-800",
  red: "bg-red-100 text-red-700",
} as const;

export function Badge({ label, tone }: { label: string; tone: keyof typeof TONES }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{label}</span>;
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ children, title, className = "" }: { children: ReactNode; title?: ReactNode; className?: string }) {
  return (
    <section className={`overflow-hidden rounded-lg border border-slate-200 bg-white ${className}`}>
      {title && <div className="border-b border-slate-100 px-4 py-2.5 text-sm font-semibold">{title}</div>}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, href }: { label: string; value: ReactNode; hint?: ReactNode; href?: string }) {
  const body = (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}
    </div>
  );
  return href ? (
    <Link href={href} className="block hover:opacity-90">
      {body}
    </Link>
  ) : (
    body
  );
}

export const Money = ({ v }: { v: number | string | null | undefined }) => <>{fmtMoney(v)}</>;

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-10 text-center text-sm text-slate-500">{children}</div>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-sm font-medium">{children ?? "—"}</div>
    </div>
  );
}

const SUMMARY_TONE = {
  amber: "text-amber-700",
  red: "text-red-700",
  green: "text-emerald-700",
} as const;

/** Summary card. With `href` it becomes a clickable filter; `active` highlights the current one. */
export function Summary({
  label,
  value,
  hint,
  tone,
  href,
  active,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: keyof typeof SUMMARY_TONE;
  href?: string;
  active?: boolean;
}) {
  const body = (
    <div
      className={`h-full rounded-lg border bg-white px-4 py-3 ${active ? "border-sky-500 ring-1 ring-sky-500" : "border-slate-200"} ${href ? "transition hover:border-sky-300 hover:shadow-sm" : ""}`}
    >
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-lg font-semibold tabular-nums ${tone ? SUMMARY_TONE[tone] : "text-slate-900"}`}>{value}</div>
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
    </div>
  );
  return href ? (
    <Link href={href} scroll={false} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

export function TabLink({ href, active, label, count }: { href: string; active: boolean; label: ReactNode; count: number }) {
  return (
    <Link
      href={href}
      scroll={false}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
        active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
      }`}
    >
      {label}
      <span className={`rounded-full px-1.5 tabular-nums ${active ? "bg-white/20" : "bg-white text-slate-500"}`}>{count}</span>
    </Link>
  );
}

/** Row of one-click filter chips ("Show: All · Overdue · …"). Optional text on the right (e.g. "Showing 1–50 of 230"). */
export function Chips({
  label = "Show:",
  items,
  right,
}: {
  label?: string;
  items: { key: string; label: ReactNode; href: string; active: boolean; count?: number }[];
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-3 py-2 text-xs">
      <span className="mr-1 text-slate-500">{label}</span>
      {items.map((x) => (
        <Link
          key={x.key}
          href={x.href}
          scroll={false}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium ${x.active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
        >
          {x.label}
          {x.count !== undefined && <span className={`tabular-nums ${x.active ? "text-white/70" : "text-slate-400"}`}>{x.count}</span>}
        </Link>
      ))}
      {right && <span className="ml-auto text-slate-500">{right}</span>}
    </div>
  );
}

/** Default rows per page for every list. */
export const PAGE_SIZE = 50;

/**
 * Cuts one page out of a list. `pageParam` is the raw URL value; out-of-range pages snap to the nearest real page.
 * Returns the rows plus what <Pager> needs.
 */
export function paginate<T>(list: T[], pageParam: unknown, size = PAGE_SIZE) {
  const total = list.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pages, Math.max(1, Number(typeof pageParam === "string" ? pageParam : "") || 1));
  return { rows: list.slice((page - 1) * size, page * size), page, pages, total, size };
}

/** Previous / Next page links under a list. With `total` + `size` it also says "Showing 51–100 of 230". */
export function Pager({ page, pages, href, total, size }: { page: number; pages: number; href: (page: number) => string; total?: number; size?: number }) {
  if (pages <= 1) return null;
  return (
    <div className="no-print flex items-center justify-between gap-2 border-t border-slate-100 px-3 py-2 text-sm">
      {page > 1 ? (
        <Link className="btn" href={href(page - 1)}>
          ← Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="text-center text-slate-500">
        Page {page} of {pages}
        {total !== undefined && size ? (
          <span className="block text-xs text-slate-400">
            Showing {(page - 1) * size + 1}–{Math.min(page * size, total)} of {total}
          </span>
        ) : null}
      </span>
      {page < pages ? (
        <Link className="btn" href={href(page + 1)}>
          Next →
        </Link>
      ) : (
        <span />
      )}
    </div>
  );
}

/** Builds a URL from current params with some changed ("" / null removes). */
export function withParams(base: string, cur: Record<string, string | undefined>, patch: Record<string, string | number | null> = {}) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...cur, ...patch })) if (v !== null && v !== undefined && v !== "") u.set(k, String(v));
  const qs = u.toString();
  return qs ? `${base}?${qs}` : base;
}

/** URL of a customer's credit ledger (khata). */
export const customerLedgerHref = (id: number | string) => `/customers/${id}/ledger`;

/** Customer name that opens the customer's credit ledger. Falls back to plain text without an id. */
export function CustomerLink({ id, name, className = "" }: { id: number | string | null | undefined; name: ReactNode; className?: string }) {
  if (id === null || id === undefined || id === "") return <>{name}</>;
  return (
    <Link href={customerLedgerHref(id)} title="Open credit ledger" className={`text-sky-700 hover:underline ${className}`}>
      {name}
    </Link>
  );
}
