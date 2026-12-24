"use client";

import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type MultiOption = { value: string; label: string };

/**
 * Pick several values from a list. Nothing picked = all (filters), unless `emptyMeansNone`. The value goes out as one comma-separated hidden field
 * (`name=1,4,7`), and a bubbling "change" is fired on it so an auto-applying filter form notices.
 */
export function MultiSelect({
  name,
  options,
  defaultValue = [],
  allLabel,
  className,
  onChange,
  emptyMeansNone = false,
}: {
  name: string;
  options: MultiOption[];
  defaultValue?: string[];
  allLabel: string;
  className?: string;
  /** Also told about every change (for forms that keep the value in state). */
  onChange?: (picked: string[]) => void;
  /** Nothing picked means none (e.g. areas a person covers): "Select all" then really picks every option. */
  emptyMeansNone?: boolean;
}) {
  const [picked, setPicked] = useState<string[]>(defaultValue);
  const [open, setOpen] = useState(false);
  const [needle, setNeedle] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const hidden = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const commit = (next: string[]) => {
    setPicked(next);
    onChange?.(next);
    if (hidden.current) {
      hidden.current.value = next.join(",");
      hidden.current.dispatchEvent(new Event("change", { bubbles: true }));
    }
  };
  const toggle = (v: string) => commit(picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v]);

  const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
  const summary = picked.length === 0 ? allLabel : picked.length === 1 ? labelOf(picked[0]) : `${labelOf(picked[0])} +${picked.length - 1}`;
  const shown = needle ? options.filter((o) => o.label.toLowerCase().includes(needle.toLowerCase())) : options;

  return (
    <div ref={box} className={cn("relative", className)}>
      <input ref={hidden} type="hidden" name={name} defaultValue={defaultValue.join(",")} />
      <button type="button" className="input flex w-full items-center justify-between gap-2 text-left" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className={cn("truncate", picked.length === 0 && "text-muted-foreground")}>{summary}</span>
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open && (
        <div className="absolute top-full left-0 z-30 mt-1 w-64 max-w-[85vw] rounded-lg border bg-popover p-1.5 text-popover-foreground shadow-lg duration-150 animate-in fade-in-0 zoom-in-95 slide-in-from-top-1">
          {options.length > 8 && <input type="text" className="input mb-1.5 h-8" placeholder="Search…" value={needle} onChange={(e) => setNeedle(e.target.value)} autoFocus />}
          <div className="mb-1 flex items-center justify-between px-1.5 text-xs">
            <span className="text-muted-foreground">{picked.length || emptyMeansNone ? `${picked.length} selected` : "All selected"}</span>
            {emptyMeansNone ? (
              options.length > 0 && (
                <button
                  type="button"
                  className="font-medium text-sky-700 hover:underline"
                  onClick={() => commit(picked.length === options.length ? [] : options.map((o) => o.value))}
                >
                  {picked.length === options.length ? "Clear" : "Select all"}
                </button>
              )
            ) : (
              picked.length > 0 && (
                <button type="button" className="font-medium text-sky-700 hover:underline" onClick={() => commit([])}>
                  Select all
                </button>
              )
            )}
          </div>
          <ul role="listbox" aria-multiselectable className="max-h-64 overflow-y-auto">
            {shown.map((o) => {
              const on = picked.includes(o.value);
              return (
                <li key={o.value}>
                  <button type="button" role="option" aria-selected={on} onClick={() => toggle(o.value)} className="flex w-full items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-sm hover:bg-muted">
                    <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", on ? "border-sky-600 bg-sky-600 text-white" : "border-input")}>
                      {on && <CheckIcon className="size-3" aria-hidden />}
                    </span>
                    <span className="truncate">{o.label}</span>
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-2 py-2 text-xs text-muted-foreground">Nothing found</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
