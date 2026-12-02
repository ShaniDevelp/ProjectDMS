import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/*
 * Route loading states. Each route's loading.tsx returns one of these, so a click on a tab or link switches page
 * at once and shows the page's shape while its data loads. Shapes roughly match the real pages to avoid a jump.
 */

function Header({ action = true }: { action?: boolean }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      {action && <Skeleton className="h-9 w-36 rounded-lg" />}
    </div>
  );
}

function Tiles({ n = 4 }: { n?: number }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3", n >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="space-y-2 rounded-xl border bg-card px-4 py-3.5 shadow-xs">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-3 w-24" />
        </div>
      ))}
    </div>
  );
}

function TableCard({ rows = 8, cols = 5, filters = true }: { rows?: number; cols?: number; filters?: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
      {filters && (
        <div className="grid gap-3 border-b bg-muted/30 p-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-9 w-full rounded-lg" />
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2 border-b px-3 py-2.5">
        {[56, 72, 64, 80].map((w, i) => (
          <Skeleton key={i} className="h-6 rounded-full" style={{ width: w }} />
        ))}
      </div>
      <div className="flex gap-4 border-b bg-muted/40 px-4 py-2.5">
        {Array.from({ length: cols }, (_, i) => (
          <Skeleton key={i} className={cn("h-3", i === 0 ? "w-32" : "ml-auto w-16")} />
        ))}
      </div>
      <div className="divide-y">
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex items-center gap-4 px-4 py-3.5" style={{ opacity: 1 - r * 0.08 }}>
            <div className="w-1/4 space-y-1.5">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-3 w-2/3" />
            </div>
            {Array.from({ length: cols - 1 }, (_, c) => (
              <Skeleton key={c} className="ml-auto h-4 w-16" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const wrap = "space-y-5 duration-300 animate-in fade-in-0";

/** Lists: documents, setup lists, deliveries, notifications… */
export function ListPageSkeleton() {
  return (
    <div className={wrap} aria-busy="true" aria-label="Loading">
      <Header />
      <Tiles />
      <TableCard />
    </div>
  );
}

/** Reports: filters card, KPI tiles, a big table. */
export function ReportPageSkeleton() {
  return (
    <div className={wrap} aria-busy="true" aria-label="Loading">
      <Header />
      <div className="flex gap-1.5 overflow-hidden rounded-2xl border bg-card p-1.5 shadow-xs">
        {[88, 104, 96, 92, 84].map((w, i) => (
          <Skeleton key={i} className="h-9 shrink-0 rounded-xl" style={{ width: w }} />
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border bg-card shadow-xs">
        <div className="flex gap-1 border-b bg-muted/30 px-4 py-3">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-7 w-20 rounded-lg" />
          ))}
        </div>
        <div className="grid gap-3 p-4 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-9 w-full rounded-lg" />
            </div>
          ))}
        </div>
      </div>
      <Tiles />
      <TableCard rows={9} cols={7} filters={false} />
    </div>
  );
}

/** One document / customer: info card, lines table, side panels. */
export function DetailPageSkeleton() {
  return (
    <div className={wrap} aria-busy="true" aria-label="Loading">
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <Skeleton className="h-8 w-72 max-w-full" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
        <Skeleton className="h-4 w-40" />
      </div>
      <div className="grid gap-4 rounded-xl border bg-card p-5 shadow-xs sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-5 w-32" />
          </div>
        ))}
      </div>
      <TableCard rows={4} cols={6} filters={false} />
      <div className="space-y-3 rounded-xl border bg-card p-5 shadow-xs">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-28 w-full rounded-lg" />
      </div>
    </div>
  );
}

/** New document forms. */
export function FormPageSkeleton() {
  return (
    <div className={wrap} aria-busy="true" aria-label="Loading">
      <Header action={false} />
      <div className="grid gap-4 rounded-xl border bg-card p-5 shadow-xs sm:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="flex items-center justify-between border-b px-5 py-4">
          <Skeleton className="h-5 w-20" />
          <Skeleton className="h-9 w-28 rounded-lg" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3 border-b px-5 py-3">
            <Skeleton className="h-10 flex-[3] rounded-lg" />
            <Skeleton className="h-10 flex-1 rounded-lg" />
            <Skeleton className="h-10 flex-1 rounded-lg" />
            <Skeleton className="h-10 flex-1 rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Phone screens (salesperson / delivery apps): stacked cards. */
export function MobileListSkeleton() {
  return (
    <div className="space-y-3 duration-300 animate-in fade-in-0" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-10 w-full rounded-xl" />
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="space-y-2 rounded-xl border bg-card p-4 shadow-xs" style={{ opacity: 1 - i * 0.12 }}>
          <div className="flex justify-between">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-16" />
          </div>
          <Skeleton className="h-3 w-2/3" />
        </div>
      ))}
    </div>
  );
}
