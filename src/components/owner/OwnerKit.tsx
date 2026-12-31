import { CalendarRangeIcon, MinusIcon, TrendingDownIcon, TrendingUpIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { fmtMoney, rsShort } from "@/lib/docs-meta";
import { fmtDay } from "@/lib/period";
import { cn } from "@/lib/utils";
import { OWNER_PERIODS, type OwnerPeriod } from "@/server/owner";

export const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
export const rs = (v: number) => `Rs ${rsShort(v)}`;
/** Whole rupees: a dashboard reads totals, paisa only add noise. */
export const money = (v: number) => fmtMoney(Math.round(v));

/** Title + period switcher. Plain links and a GET form, so it works before any script loads. */
export function OwnerHeader({ title, path, period }: { title: string; path: string; period: OwnerPeriod }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          <CalendarRangeIcon className="size-4" aria-hidden />
          {period.from === period.to ? fmtDay(period.from) : `${fmtDay(period.from)} – ${fmtDay(period.to)}`}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Period" className="inline-flex rounded-lg border bg-card p-0.5 shadow-xs">
          {OWNER_PERIODS.map((o) => (
            <Link
              key={o.key}
              href={`${path}?period=${o.key}`}
              aria-current={period.key === o.key ? "true" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                period.key === o.key ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {o.label}
            </Link>
          ))}
        </nav>
        <form method="get" action={path} className={cn("inline-flex items-center gap-1 rounded-lg border bg-card p-0.5 shadow-xs", period.key === "custom" && "ring-2 ring-primary/30")}>
          <input type="date" name="from" defaultValue={period.from} aria-label="From" className="h-7 rounded-md bg-transparent px-1.5 text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" required />
          <span className="text-xs text-muted-foreground" aria-hidden>
            –
          </span>
          <input type="date" name="to" defaultValue={period.to} aria-label="To" className="h-7 rounded-md bg-transparent px-1.5 text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" required />
          <button type="submit" className="h-7 rounded-md bg-muted px-2.5 text-xs font-medium hover:bg-accent">
            Go
          </button>
        </form>
      </div>
    </div>
  );
}

/** ▲ 12% / ▼ 8% against the previous period. `invert`: a fall is good news (returns, overdue). */
export function Delta({ now, before, invert, label = "vs previous" }: { now: number; before: number; invert?: boolean; label?: string }) {
  if (!before && !now) return <span className="text-muted-foreground">—</span>;
  if (!before) return <span className="text-muted-foreground">New {label.replace(/^vs /, "vs ")}</span>;
  const p = ((now - before) / Math.abs(before)) * 100;
  const flat = Math.abs(p) < 0.5;
  const good = flat ? null : (p > 0) !== !!invert;
  const Icon = flat ? MinusIcon : p > 0 ? TrendingUpIcon : TrendingDownIcon;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 rounded-full px-1.5 py-px font-medium tabular-nums",
          good === null
            ? "bg-muted text-muted-foreground"
            : good
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400"
              : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400",
        )}
      >
        <Icon className="size-3" aria-hidden />
        {Math.abs(p).toFixed(0)}%
      </span>
      <span className="text-muted-foreground">{label}</span>
    </span>
  );
}

const ICON_TONE = {
  primary: "bg-primary/10 text-primary",
  green: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400",
  amber: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400",
  red: "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400",
  sky: "bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400",
} as const;

export function Kpi({
  label,
  value,
  sub,
  icon: Icon,
  tone = "primary",
  valueTone,
  hero,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  icon: LucideIcon;
  tone?: keyof typeof ICON_TONE;
  valueTone?: "red" | "amber" | "green";
  hero?: boolean;
}) {
  return (
    <div className={cn("rounded-xl border bg-card px-4 py-3.5 shadow-xs", hero && "bg-gradient-to-br from-primary/[0.07] to-transparent")}>
      <div className="flex min-w-0 items-center gap-2">
        <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", ICON_TONE[tone])} aria-hidden>
          <Icon className="size-4" />
        </span>
        <div className="truncate text-xs font-medium text-muted-foreground">{label}</div>
      </div>
      <div
        className={cn(
          "mt-2.5 truncate font-semibold tracking-tight tabular-nums",
          hero ? "text-3xl" : "text-2xl",
          valueTone === "red" ? "text-red-700 dark:text-red-400" : valueTone === "amber" ? "text-amber-700 dark:text-amber-400" : valueTone === "green" ? "text-emerald-700 dark:text-emerald-400" : "text-foreground",
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-1 text-xs">{sub}</div>}
    </div>
  );
}

export function Panel({ title, action, children, className, bodyClass }: { title: string; action?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cn("flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs", className)}>
      <div className="flex min-h-12 items-center justify-between gap-2 border-b px-4 py-2.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      <div className={cn("flex-1", bodyClass)}>{children}</div>
    </section>
  );
}

export type HealthState = "good" | "watch" | "bad";
const HEALTH = {
  good: { dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400", label: "Healthy", ring: "ring-emerald-600/15" },
  watch: { dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-400", label: "Watch", ring: "ring-amber-600/20" },
  bad: { dot: "bg-red-500", text: "text-red-700 dark:text-red-400", label: "Act now", ring: "ring-red-600/20" },
} as const;

export type HealthItem = { label: string; value: string; state: HealthState; gauge: number };
const ORDER: Record<HealthState, number> = { bad: 0, watch: 1, good: 2 };

/** Score ring + every health check as a full-width row (worst first), status as word + dot, never colour alone. */
export function HealthBoard({ score, items }: { score: number; items: HealthItem[] }) {
  const state: HealthState = score >= 70 ? "good" : score >= 45 ? "watch" : "bad";
  const r = 34;
  const c = 2 * Math.PI * r;
  const color = state === "good" ? "#10b981" : state === "watch" ? "#f59e0b" : "#dc2626";
  const sorted = [...items].sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  const count = (s: HealthState) => items.filter((i) => i.state === s).length;
  return (
    <section aria-label="Business health" className="grid overflow-hidden rounded-xl border bg-card shadow-xs lg:grid-cols-[17rem_1fr]">
      <div className="flex flex-col items-center justify-center gap-3 border-b px-5 py-6 lg:border-r lg:border-b-0">
        <svg viewBox="0 0 84 84" className="size-32 -rotate-90" role="img" aria-label={`Business health ${score} out of 100`}>
          <circle cx="42" cy="42" r={r} fill="none" stroke="var(--muted)" strokeWidth="7" />
          <circle cx="42" cy="42" r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} />
          <text x="42" y="40" transform="rotate(90 42 42)" textAnchor="middle" dominantBaseline="central" fontSize="24" fontWeight="700" fill="currentColor">
            {score}
          </text>
          <text x="42" y="56" transform="rotate(90 42 42)" textAnchor="middle" dominantBaseline="central" fontSize="8" fill="var(--muted-foreground)">
            of 100
          </text>
        </svg>
        <div className="text-center">
          <div className="text-xs font-medium text-muted-foreground">Business health</div>
          <div className={cn("text-lg font-semibold", HEALTH[state].text)}>{state === "good" ? "Strong" : state === "watch" ? "Needs watching" : "Needs action"}</div>
        </div>
        <div className="flex flex-wrap justify-center gap-1.5 text-xs">
          {(["bad", "watch", "good"] as const).map((s) =>
            count(s) ? (
              <span key={s} className={cn("inline-flex items-center gap-1.5 rounded-full bg-muted/60 px-2 py-0.5 font-medium", HEALTH[s].text)}>
                <span className={cn("size-1.5 rounded-full", HEALTH[s].dot)} aria-hidden />
                {count(s)} {HEALTH[s].label}
              </span>
            ) : null,
          )}
        </div>
      </div>
      <ul className="grid content-center gap-x-10 gap-y-1 px-5 py-4 md:grid-cols-2">
        {sorted.map((h) => {
          const t = HEALTH[h.state];
          return (
            <li key={h.label} className="py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted-foreground">{h.label}</span>
                <span className="text-base font-semibold tabular-nums">{h.value}</span>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className={cn("h-full rounded-full", t.dot)} style={{ width: `${Math.max(3, Math.min(100, h.gauge))}%` }} />
                </div>
                <span className={cn("inline-flex w-16 shrink-0 items-center justify-end gap-1.5 text-[11px] font-semibold", t.text)}>
                  <span className={cn("size-2 rounded-full", t.dot)} aria-hidden />
                  {t.label}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Horizontal bars, one series, value labelled at the end of each row. */
export function BarList({
  rows,
  empty,
  color = "var(--primary)",
  format = money,
}: {
  rows: { key: string | number; label: ReactNode; value: number; sub?: ReactNode }[];
  empty: string;
  color?: string;
  format?: (v: number) => string;
}) {
  if (!rows.length) return <Empty text={empty} />;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-3.5 px-4 py-4">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate text-foreground">{r.label}</span>
            <span className="shrink-0 font-medium tabular-nums">
              {format(r.value)}
              {r.sub && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{r.sub}</span>}
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** One bar split into parts (2px gaps), with a labelled legend underneath. */
export function SplitBar({ parts, format = money }: { parts: { key: string; label: string; value: number; color: string }[]; format?: (v: number) => string }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  if (total <= 0) return <Empty text="Nothing yet" />;
  return (
    <div className="px-4 py-4">
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
        {parts.map((p) => (p.value > 0 ? <div key={p.key} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} /> : null))}
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: p.color }} aria-hidden />
            <span className="flex-1 truncate text-muted-foreground">{p.label}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{pct(p.value, total).toFixed(0)}%</span>
            <span className={cn("w-28 text-right tabular-nums", p.value > 0 ? "font-medium" : "text-muted-foreground/60")}>{format(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Thin progress meter for table cells. */
export function Meter({ value, tone = "primary" }: { value: number; tone?: "primary" | "green" | "amber" | "red" }) {
  const bg = tone === "green" ? "bg-emerald-500" : tone === "amber" ? "bg-amber-500" : tone === "red" ? "bg-red-500" : "bg-primary";
  return (
    <div className="h-1.5 w-full min-w-12 overflow-hidden rounded-full bg-muted" aria-hidden>
      <div className={cn("h-full rounded-full", bg)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="px-4 py-10 text-center text-sm text-muted-foreground">{text}</div>;
}

/** Small figure inside a panel header strip. */
export function Stat({ label, value, tone }: { label: string; value: string; tone?: "red" | "green" | "amber" }) {
  return (
    <div className="min-w-0 rounded-lg bg-muted/50 px-3 py-2">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className={cn("truncate font-semibold tabular-nums", tone === "red" ? "text-red-700 dark:text-red-400" : tone === "green" ? "text-emerald-700 dark:text-emerald-400" : tone === "amber" ? "text-amber-700 dark:text-amber-400" : "")}>
        {value}
      </div>
    </div>
  );
}

export function Initials({ name, className }: { name: string; className?: string }) {
  const ini = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/80 to-primary text-xs font-semibold text-primary-foreground", className)} aria-hidden>
      {ini || "?"}
    </span>
  );
}

const RANK = ["bg-amber-100 text-amber-800", "bg-slate-200 text-slate-700", "bg-orange-100 text-orange-800"];
export function Rank({ i }: { i: number }) {
  return (
    <span className={cn("inline-flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums", RANK[i] ?? "bg-muted text-muted-foreground")}>
      {i + 1}
    </span>
  );
}
