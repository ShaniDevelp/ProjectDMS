import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { fmtMoney } from "@/lib/docs-meta";
import { cn } from "@/lib/utils";

const TONES = {
  gray: "bg-slate-100 text-slate-700 ring-slate-500/15",
  blue: "bg-sky-50 text-sky-700 ring-sky-600/20",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/25",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  red: "bg-red-50 text-red-700 ring-red-600/20",
} as const;

const DOTS = {
  gray: "bg-slate-400",
  blue: "bg-sky-500",
  amber: "bg-amber-500",
  green: "bg-emerald-500",
  red: "bg-red-500",
} as const;

/** Status pill (shadcn Badge look with a coloured dot). */
export function Badge({ label, tone }: { label: string; tone: keyof typeof TONES }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", TONES[tone])}>
      <span className={cn("size-1.5 rounded-full", DOTS[tone])} aria-hidden />
      {label}
    </span>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** shadcn-style card. `title` renders a header row. */
export function Card({ children, title, className = "" }: { children: ReactNode; title?: ReactNode; className?: string }) {
  return (
    <section className={cn("overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs", className)}>
      {title && <div className="border-b px-4 py-3 text-sm font-semibold">{title}</div>}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, href }: { label: string; value: ReactNode; hint?: ReactNode; href?: string }) {
  const body = (
    <div className={cn("h-full rounded-xl border bg-card px-4 py-3.5 shadow-xs", href && "transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md")}>
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
  return href ? (
    <Link href={href} className="block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {body}
    </Link>
  ) : (
    body
  );
}

export const Money = ({ v }: { v: number | string | null | undefined }) => <>{fmtMoney(v)}</>;

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-12 text-center text-sm text-muted-foreground">{children}</div>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm font-medium">{children ?? "—"}</div>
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
      className={cn(
        "h-full rounded-xl border bg-card px-4 py-3 shadow-xs",
        active && "border-sky-500 ring-2 ring-sky-500/20",
        href && "transition hover:border-sky-300 hover:shadow-md",
      )}
    >
      <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{label}</div>
      <div className={cn("mt-1 text-lg font-semibold tracking-tight tabular-nums", tone ? SUMMARY_TONE[tone] : "text-foreground")}>{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
  return href ? (
    <Link href={href} scroll={false} className="block rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {body}
    </Link>
  ) : (
    body
  );
}

/** Segmented tab link (shadcn Tabs look). */
export function TabLink({ href, active, label, count }: { href: string; active: boolean; label: ReactNode; count: number }) {
  return (
    <Link
      href={href}
      scroll={false}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
        active ? "bg-foreground text-background shadow-sm" : "bg-muted text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      {label}
      <span className={cn("rounded-full px-1.5 tabular-nums", active ? "bg-white/20" : "bg-background text-muted-foreground")}>{count}</span>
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
    <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2.5 text-xs">
      <span className="mr-1 text-muted-foreground">{label}</span>
      {items.map((x) => (
        <Link
          key={x.key}
          href={x.href}
          scroll={false}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-medium",
            x.active ? "border-foreground bg-foreground text-background shadow-sm" : "border-transparent bg-muted text-muted-foreground hover:border-border hover:bg-background hover:text-foreground",
          )}
        >
          {x.label}
          {x.count !== undefined && <span className={cn("tabular-nums", x.active ? "text-background/70" : "text-muted-foreground/70")}>{x.count}</span>}
        </Link>
      ))}
      {right && <span className="ml-auto text-muted-foreground">{right}</span>}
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
    <div className="no-print flex items-center justify-between gap-2 border-t px-3 py-2.5 text-sm">
      {page > 1 ? (
        <Link className="btn h-8" href={href(page - 1)}>
          <ChevronLeftIcon /> Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="text-center text-muted-foreground">
        Page {page} of {pages}
        {total !== undefined && size ? (
          <span className="block text-xs text-muted-foreground/80">
            Showing {(page - 1) * size + 1}–{Math.min(page * size, total)} of {total}
          </span>
        ) : null}
      </span>
      {page < pages ? (
        <Link className="btn h-8" href={href(page + 1)}>
          Next <ChevronRightIcon />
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
    <Link href={customerLedgerHref(id)} title="Open credit ledger" className={cn("font-medium text-sky-700 underline-offset-4 hover:underline", className)}>
      {name}
    </Link>
  );
}
