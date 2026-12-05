"use client";

import { ArrowRightIcon, RotateCcwIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AutoFilterForm } from "@/components/AutoFilterForm";
import type { Period, PeriodPreset } from "@/lib/period";
import { cn } from "@/lib/utils";

/**
 * The one filter card used across the app: quick periods + dates on top, the page's other filters below.
 * Everything applies as you pick it. The range goes to the URL as `period=<key>` or `from` / `to`
 * (see src/lib/period.ts, which reads it back with Today as the default).
 */
export function PeriodFilterBar({
  action,
  presets,
  value,
  resetHref,
  hidden,
  showPeriod = true,
  children,
}: {
  action: string;
  presets: PeriodPreset[];
  value: Period;
  /** Shown as "Reset" when set (pass null when nothing is filtered). */
  resetHref?: string | null;
  /** Extra values kept in the URL (e.g. the active tab). */
  hidden?: Record<string, string | null | undefined>;
  /** False hides the dates (for a view where they don't apply). */
  showPeriod?: boolean;
  /** The other filters, laid out in an even row under the dates. */
  children?: ReactNode;
}) {
  const [p, setP] = useState<string>(value.period);
  const [dates, setDates] = useState({ from: value.from, to: value.to });
  const periodRef = useRef<HTMLInputElement>(null);
  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);

  // Follow the server when the URL changes from outside (Reset, a link on the page).
  const key = `${value.period}|${value.from}|${value.to}`;
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    setP(value.period);
    setDates({ from: value.from, to: value.to });
  }
  useEffect(() => {
    const custom = value.period === "custom";
    writeHidden([periodRef.current, fromRef.current, toRef.current], [custom ? "" : value.period, custom ? value.from : "", custom ? value.to : ""]);
  }, [value.period, value.from, value.to]);

  // Sliding highlight under the active period.
  const segRef = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = segRef.current?.querySelector<HTMLElement>(`[data-key="${p}"]`);
    if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth });
  }, [p]);

  /** Set the hidden fields first, then tell the form (it reads them on "change"). */
  const apply = (period: string, from: string, to: string) => {
    writeHidden([periodRef.current, fromRef.current, toRef.current], [period, from, to]);
    periodRef.current?.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const pickPeriod = (x: PeriodPreset) => {
    setP(x.key);
    setDates({ from: x.from, to: x.to });
    apply(x.key, "", "");
  };
  const changeDate = (k: "from" | "to", v: string) => {
    const next = { ...dates, [k]: v };
    setDates(next);
    setP("custom");
    apply("", next.from, next.to);
  };

  const initial = value.period === "custom";
  return (
    <AutoFilterForm action={action} className="no-print relative z-20 mb-4 space-y-3 rounded-2xl border bg-card p-3 shadow-xs">
      {Object.entries(hidden ?? {}).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <input ref={periodRef} type="hidden" name="period" defaultValue={initial ? "" : value.period} />
      <input ref={fromRef} type="hidden" name="from" defaultValue={initial ? value.from : ""} />
      <input ref={toRef} type="hidden" name="to" defaultValue={initial ? value.to : ""} />

      {showPeriod && (
        <div className="flex flex-wrap items-center gap-2">
          <div ref={segRef} role="radiogroup" aria-label="Period" className="relative flex max-w-full overflow-x-auto rounded-xl bg-muted p-1 [scrollbar-width:none]">
            {pill && (
              <span
                aria-hidden
                className="absolute top-1 bottom-1 rounded-lg bg-background shadow-sm ring-1 ring-black/5 transition-[left,width] duration-300 ease-[cubic-bezier(.2,.8,.2,1)]"
                style={{ left: pill.left, width: pill.width }}
              />
            )}
            {presets.map((x) => (
              <button
                key={x.key}
                type="button"
                role="radio"
                aria-checked={p === x.key}
                data-key={x.key}
                onClick={() => pickPeriod(x)}
                className={cn(
                  "relative z-10 shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors duration-200",
                  p === x.key ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {x.label}
              </button>
            ))}
            <span data-key="custom" className={cn("relative z-10 shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium", p === "custom" ? "text-foreground" : "text-muted-foreground/60")}>
              Custom
            </span>
          </div>
          {/* No `name`: these only feed the hidden fields above, and the form ignores their own events. */}
          <div className="flex items-center gap-1.5 rounded-lg border border-input bg-background px-2 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/40">
            <input type="date" data-no-auto aria-label="From" value={dates.from} onChange={(e) => changeDate("from", e.target.value)} className="h-9 bg-transparent text-sm outline-none" />
            <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <input type="date" data-no-auto aria-label="To" value={dates.to} onChange={(e) => changeDate("to", e.target.value)} className="h-9 bg-transparent text-sm outline-none" />
          </div>
          {resetHref && <ResetLink href={resetHref} />}
        </div>
      )}

      {(children || (!showPeriod && resetHref)) && (
        <div className="flex flex-wrap items-center gap-2 [&>*]:min-w-0 [&>*]:flex-[1_1_12rem]">
          {children}
          {!showPeriod && resetHref && <ResetLink href={resetHref} />}
        </div>
      )}
    </AutoFilterForm>
  );
}

function writeHidden(inputs: (HTMLInputElement | null)[], values: string[]) {
  inputs.forEach((el, i) => {
    if (el) el.value = values[i];
  });
}

function ResetLink({ href }: { href: string }) {
  return (
    <Link
      href={href}
      scroll={false}
      className="ml-auto inline-flex !flex-none items-center gap-1 rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground duration-200 animate-in fade-in-0 hover:bg-muted hover:text-foreground"
    >
      <RotateCcwIcon className="size-3.5" aria-hidden /> Reset
    </Link>
  );
}
