"use client";

import { ArrowRightIcon, CalendarDaysIcon, RotateCcwIcon, SlidersHorizontalIcon, StoreIcon, UserRoundIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { MultiSelect, type MultiOption } from "@/components/MultiSelect";
import { cn } from "@/lib/utils";

type Preset = { key: string; label: string; from: string; to: string };

/**
 * Sales report filters. Every change applies at once (URL updates in place, so a view can be shared or bookmarked).
 * Period is a sliding segmented control; dates, customers and salespeople sit below; picked filters show as chips.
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
  sort,
  sorts,
  keep,
  summary,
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
  sort: string;
  sorts: { value: string; label: string }[];
  /** Params that are not filters but must survive (e.g. the status tab). */
  keep: Record<string, string | undefined>;
  summary: string;
  canReset: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [p, setP] = useState(period);
  const [dates, setDates] = useState({ from, to });
  const formRef = useRef<HTMLFormElement>(null);

  // ───── sliding highlight under the active period ─────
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
    for (const [k, v] of Object.entries(keep)) if (v) params.set(k, v);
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
  // Dates are handled by their own onChange.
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
    setP("");
    go({ period: "", from: next.from, to: next.to });
  };
  const drop = (name: "customer" | "rep", id: string) => {
    const list = (name === "customer" ? customers : reps).filter((x) => x !== id);
    go({ [name]: list.join(",") });
  };

  const labelOf = (opts: MultiOption[], v: string) => opts.find((o) => o.value === v)?.label ?? v;
  const chips = [
    ...customers.map((id) => ({ name: "customer" as const, id, icon: StoreIcon, label: labelOf(customerOptions, id) })),
    ...reps.map((id) => ({ name: "rep" as const, id, icon: UserRoundIcon, label: labelOf(repOptions, id) })),
  ];

  return (
    <section className="no-print relative mb-4 overflow-hidden rounded-2xl border bg-card shadow-xs" aria-busy={pending}>
      {/* Loading bar while the report reloads */}
      <div className={cn("absolute inset-x-0 top-0 h-0.5 overflow-hidden transition-opacity duration-300", pending ? "opacity-100" : "opacity-0")} aria-hidden>
        <div className="h-full w-1/3 animate-[bar-slide_1.1s_ease-in-out_infinite] rounded-full bg-sky-500" />
      </div>

      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <input type="hidden" name="period" value={p} />

        {/* ───── Period ───── */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <SlidersHorizontalIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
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
                    "relative z-10 shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-200",
                    p === x.key ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {x.label}
                </button>
              ))}
              <span
                data-key="custom"
                className={cn(
                  "relative z-10 shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors duration-200",
                  p ? "text-muted-foreground/60" : "text-foreground",
                )}
              >
                Custom
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <span className="text-muted-foreground tabular-nums">{summary}</span>
            {canReset && (
              <button
                type="button"
                onClick={() => start(() => router.replace(base, { scroll: false }))}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-muted-foreground transition-colors animate-in fade-in-0 hover:bg-muted hover:text-foreground"
              >
                <RotateCcwIcon className="size-3.5" aria-hidden /> Reset
              </button>
            )}
          </div>
        </div>

        {/* ───── Fields ───── */}
        <div className={cn("grid gap-3 px-4 py-4 transition-opacity duration-200 md:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)]", pending && "opacity-70")}>
          <Field icon={CalendarDaysIcon} label="Dates">
            <div className="flex items-center gap-1.5 rounded-lg border border-input bg-background px-2 shadow-xs transition-shadow focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/40">
              <input type="date" name="from" aria-label="From" value={dates.from} onChange={(e) => changeDate("from", e.target.value)} className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none" />
              <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <input type="date" name="to" aria-label="To" value={dates.to} onChange={(e) => changeDate("to", e.target.value)} className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none" />
            </div>
          </Field>
          <Field icon={StoreIcon} label="Customers">
            <MultiSelect key={customers.join(",")} name="customer" options={customerOptions} defaultValue={customers} allLabel="All customers" />
          </Field>
          <Field icon={UserRoundIcon} label="Salespeople">
            <MultiSelect key={reps.join(",")} name="rep" options={repOptions} defaultValue={reps} allLabel="All salespeople" />
          </Field>
          <Field label="Sort salespeople">
            <select name="sort" defaultValue={sort} className="input">
              {sorts.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {/* ───── Picked filters ───── */}
        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t bg-muted/20 px-4 py-2.5">
            <span className="mr-1 text-xs text-muted-foreground">Showing only:</span>
            {chips.map((c) => (
              <span
                key={`${c.name}-${c.id}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 py-0.5 pr-1 pl-2.5 text-xs font-medium text-sky-800 duration-200 animate-in fade-in-0 zoom-in-95"
              >
                <c.icon className="size-3" aria-hidden />
                {c.label}
                <button
                  type="button"
                  onClick={() => drop(c.name, c.id)}
                  className="rounded-full p-0.5 text-sky-700 transition-colors hover:bg-sky-200/70"
                  aria-label={`Remove ${c.label}`}
                >
                  <XIcon className="size-3" aria-hidden />
                </button>
              </span>
            ))}
            {chips.length > 1 && (
              <button type="button" onClick={() => go({ customer: "", rep: "" })} className="ml-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:underline">
                Clear all
              </button>
            )}
          </div>
        )}
      </form>
    </section>
  );
}

function Field({ icon: Icon, label, children }: { icon?: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1.5">
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {Icon && <Icon className="size-3.5" />}
        {label}
      </span>
      {children}
    </label>
  );
}
