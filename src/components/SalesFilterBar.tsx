"use client";

import { ArrowRightIcon, RotateCcwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { MultiSelect, type MultiOption } from "@/components/MultiSelect";
import { cn } from "@/lib/utils";

type Preset = { key: string; label: string; from: string; to: string };

/**
 * Sales report filters in one card: period, dates, customers, salespeople and status.
 * Every change applies at once (the URL updates in place, so a view can be shared or bookmarked).
 */
export function SalesFilterBar({
  base,
  presets,
  period,
  from,
  to,
  customers,
  reps,
  customerOptions,
  repOptions,
  status,
  statuses,
  canReset,
}: {
  base: string;
  presets: Preset[];
  /** Active preset key, or "" for custom dates. */
  period: string;
  from: string;
  to: string;
  customers: string[];
  reps: string[];
  customerOptions: MultiOption[];
  repOptions: MultiOption[];
  status: string;
  statuses: { value: string; label: string; count: number }[];
  canReset: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [p, setP] = useState(period);
  const [dates, setDates] = useState({ from, to });
  const formRef = useRef<HTMLFormElement>(null);

  // Sliding highlight under the active period.
  const segRef = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = segRef.current?.querySelector<HTMLElement>(`[data-key="${p || "custom"}"]`);
    if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth });
  }, [p]);

  const go = (patch: Record<string, string> = {}) => {
    const form = formRef.current;
    if (!form) return;
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (typeof v === "string" && v) params.set(k, v);
    for (const [k, v] of Object.entries(patch)) {
      if (v) params.set(k, v);
      else params.delete(k);
    }
    // A preset carries its own dates; custom dates drop the preset.
    if (params.get("period")) {
      params.delete("from");
      params.delete("to");
    }
    const qs = params.toString();
    start(() => router.replace(qs ? `${base}?${qs}` : base, { scroll: false }));
  };

  // Selects and the multi-selects' hidden inputs fire a native bubbling "change" (React's onChange skips hidden inputs).
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const onChange = (e: Event) => {
      const name = (e.target as HTMLInputElement).name;
      if (name === "from" || name === "to") return;
      goRef.current();
    };
    form.addEventListener("change", onChange);
    return () => form.removeEventListener("change", onChange);
  }, []);

  const pickPeriod = (x: Preset) => {
    setP(x.key);
    setDates({ from: x.from, to: x.to });
    go({ period: x.key });
  };
  const changeDate = (k: "from" | "to", v: string) => {
    const next = { ...dates, [k]: v };
    setDates(next);
    setP("custom");
    go({ period: "", from: next.from, to: next.to });
  };

  return (
    <section className="no-print relative mb-4 overflow-hidden rounded-2xl border bg-card shadow-xs" aria-busy={pending}>
      <div className={cn("absolute inset-x-0 top-0 h-0.5 overflow-hidden transition-opacity duration-300", pending ? "opacity-100" : "opacity-0")} aria-hidden>
        <div className="h-full w-1/3 animate-[bar-slide_1.1s_ease-in-out_infinite] rounded-full bg-sky-500" />
      </div>

      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
        className={cn("space-y-3 p-3 transition-opacity duration-200", pending && "opacity-70")}
      >
        <input type="hidden" name="period" value={p === "custom" ? "" : p} />

        {/* Period + dates */}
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
          <div className="flex items-center gap-1.5 rounded-lg border border-input bg-background px-2 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/40">
            <input type="date" name="from" aria-label="From" value={dates.from} onChange={(e) => changeDate("from", e.target.value)} className="h-9 bg-transparent text-sm outline-none" />
            <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <input type="date" name="to" aria-label="To" value={dates.to} onChange={(e) => changeDate("to", e.target.value)} className="h-9 bg-transparent text-sm outline-none" />
          </div>
          {canReset && (
            <button
              type="button"
              onClick={() => start(() => router.replace(base, { scroll: false }))}
              className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground duration-200 animate-in fade-in-0 hover:bg-muted hover:text-foreground"
            >
              <RotateCcwIcon className="size-3.5" aria-hidden /> Reset
            </button>
          )}
        </div>

        {/* Who + status */}
        <div className="grid gap-2 sm:grid-cols-3">
          <MultiSelect key={`c-${customers.join(",")}`} name="customer" options={customerOptions} defaultValue={customers} allLabel="All customers" />
          <MultiSelect key={`r-${reps.join(",")}`} name="rep" options={repOptions} defaultValue={reps} allLabel="All salespeople" />
          <select key={`s-${status}`} name="show" defaultValue={status === "all" ? "" : status} className="input" aria-label="Status">
            {statuses.map((x) => (
              <option key={x.value} value={x.value === "all" ? "" : x.value}>
                {x.label} ({x.count})
              </option>
            ))}
          </select>
        </div>
      </form>
    </section>
  );
}
