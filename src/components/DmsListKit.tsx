import { ArrowRightIcon, SearchIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Empty state with a soft round icon, a title and an optional line below. */
export function EmptyState({ icon: Icon, title, children, tone = "muted" }: { icon: LucideIcon; title: ReactNode; children?: ReactNode; tone?: "muted" | "good" }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
      <span
        className={cn(
          "flex size-11 items-center justify-center rounded-full",
          tone === "good" ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10" : "bg-muted text-muted-foreground",
        )}
        aria-hidden
      >
        <Icon className="size-5" />
      </span>
      <div className={cn("text-sm font-medium", tone === "good" ? "text-emerald-700 dark:text-emerald-400" : "text-foreground")}>{title}</div>
      {children && <div className="max-w-sm text-xs text-muted-foreground">{children}</div>}
    </div>
  );
}

/** Small tinted "next step" button used in table rows (Create Invoice →, Receive →, Pay →). */
export function NextActionLink({ href, children, icon: Icon, className }: { href: string; children: ReactNode; icon?: LucideIcon; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 text-xs font-medium whitespace-nowrap text-sky-700 transition-colors hover:border-sky-300 hover:bg-sky-100 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-300 dark:hover:bg-sky-500/20",
        className,
      )}
    >
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {children}
      {!Icon && <ArrowRightIcon className="size-3.5" aria-hidden />}
    </Link>
  );
}

/** Label + control stacked, for GET filter forms. */
export function FilterField({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn("grid gap-1.5", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/** Search box with a leading magnifier icon. Plain `<input type="search">` underneath (works in GET forms). */
export function SearchInput({ className, ...props }: Omit<ComponentProps<"input">, "type">) {
  return (
    <span className="relative block">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input type="search" {...props} className={cn("input pl-8", className)} />
    </span>
  );
}

/** Bold section heading with an optional icon, for card headers. */
export function CardHeading({ icon: Icon, children, right }: { icon?: LucideIcon; children: ReactNode; right?: ReactNode }) {
  return (
    <span className="flex flex-wrap items-center justify-between gap-2">
      <span className="flex items-center gap-2">
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
        {children}
      </span>
      {right}
    </span>
  );
}
