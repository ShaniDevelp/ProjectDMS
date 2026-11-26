import { FilterIcon, InboxIcon, RotateCcwIcon, SlidersHorizontalIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Shared layout pieces for the /reports pages, so every report looks the same:
 *   <ReportFilters>  GET filter bar in a card (hidden on print)
 *   <KpiGrid>        summary-card row
 *   <ReportSection>  card holding a table, with optional header / toolbar / footer note
 *   <ReportTable>    scroll wrapper + `.tbl` with sticky header and sticky totals row
 *   <ReportEmpty>    empty state with an icon
 */

/** GET filter bar. `hidden` keeps extra params (empty values are dropped). `summary` also prints under the header. */
export function ReportFilters({
  action,
  hidden,
  children,
  resetHref,
  canReset = false,
  summary,
  top,
  submitLabel = "Apply",
}: {
  action: string;
  hidden?: Record<string, string | undefined | null>;
  children: ReactNode;
  resetHref?: string;
  canReset?: boolean;
  summary?: ReactNode;
  /** Rendered between the header and the form (e.g. period chips, place tabs). */
  top?: ReactNode;
  submitLabel?: string;
}) {
  const hid = Object.entries(hidden ?? {}).filter((e): e is [string, string] => Boolean(e[1]));
  return (
    <>
      <section className="no-print mb-4 overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b px-4 py-2.5">
          <span className="inline-flex items-center gap-2 text-sm font-semibold">
            <SlidersHorizontalIcon className="size-4 text-muted-foreground" aria-hidden />
            Filters
          </span>
          {summary && <span className="text-xs text-muted-foreground">{summary}</span>}
        </div>
        {top}
        <form method="get" action={action} className="flex flex-wrap items-end gap-3 p-4 text-sm">
          {hid.map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          {children}
          <div className="flex items-center gap-1.5">
            <button className="btn-primary" type="submit">
              <FilterIcon aria-hidden />
              {submitLabel}
            </button>
            {canReset && resetHref && (
              <Link
                href={resetHref}
                className="inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground [&_svg]:size-4"
              >
                <RotateCcwIcon aria-hidden />
                Reset
              </Link>
            )}
          </div>
        </form>
      </section>
      {summary && <p className="mb-3 hidden text-sm text-muted-foreground print:block">{summary}</p>}
    </>
  );
}

/** Labelled field inside <ReportFilters>. `size` controls how much room it takes in the wrapping row. */
export function FilterField({ label, children, size = "md" }: { label: string; children: ReactNode; size?: "sm" | "md" | "lg" }) {
  return (
    <label className={cn("grid min-w-0 gap-1.5", size === "lg" ? "grow-[2] basis-64" : size === "sm" ? "grow basis-36" : "grow basis-44")}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/** Row of <Summary> cards. */
export function KpiGrid({ children, cols = 4 }: { children: ReactNode; cols?: 3 | 4 }) {
  return (
    <div className={cn("mb-4 grid gap-3 sm:grid-cols-2", cols === 3 ? "lg:grid-cols-3 print:grid-cols-3" : "lg:grid-cols-4 print:grid-cols-4")}>{children}</div>
  );
}

/** Card for a report table. `toolbar` sits under the header (tabs, chips); `note` is the small explanation at the bottom. */
export function ReportSection({
  title,
  icon: Icon,
  description,
  toolbar,
  note,
  children,
  className,
  id,
}: {
  title?: ReactNode;
  icon?: LucideIcon;
  description?: ReactNode;
  toolbar?: ReactNode;
  note?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn("mb-4 overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs print:shadow-none", className)}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b px-4 py-3">
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
            {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
            {title}
          </h2>
          {description && <span className="text-xs text-muted-foreground">{description}</span>}
        </div>
      )}
      {toolbar}
      {children}
      {note && <div className="border-t px-4 py-2.5 text-xs text-muted-foreground">{note}</div>}
    </section>
  );
}

/** `.tbl` inside a scroll box: horizontal scroll on phones, sticky header and sticky totals row. */
export function ReportTable({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "max-h-[70vh] overflow-auto overscroll-x-contain print:max-h-none print:overflow-visible",
        "[&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10 [&_thead_th]:bg-muted [&_thead_th]:shadow-[inset_0_-1px_0_var(--border)]",
        "[&_tfoot_td]:sticky [&_tfoot_td]:bottom-0 [&_tfoot_td]:z-10 [&_tfoot_td]:bg-muted [&_tfoot_td]:shadow-[inset_0_1px_0_var(--border)]",
        className,
      )}
    >
      <table className="tbl">{children}</table>
    </div>
  );
}

/** Empty state with an icon, a short title and optional help / action. */
export function ReportEmpty({ icon: Icon = InboxIcon, title, children, action }: { icon?: LucideIcon; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-5" aria-hidden />
      </div>
      <div className="mt-3 text-sm font-medium text-foreground">{title}</div>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Plain link inside report text (empty states, notes). */
export function ReportLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link className="font-medium text-primary underline-offset-4 hover:underline" href={href}>
      {children}
    </Link>
  );
}
