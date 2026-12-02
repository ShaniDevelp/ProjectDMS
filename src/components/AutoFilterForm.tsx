"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition, type CSSProperties, type ReactNode } from "react";

/**
 * Filter bar that applies itself: dropdowns, dates and multi-selects apply at once, typing in the search box applies after
 * a short pause. It stays a plain GET form (works without JS) and rewrites the URL in place, so filters are still shareable.
 * Listens to native events so custom controls only need to fire a bubbling "change" on their hidden input.
 * A hidden `f=1` marks "the user has chosen filters", so page defaults (like today's date) stop applying.
 */
export function AutoFilterForm({ action, className, style, children }: { action: string; className?: string; style?: CSSProperties; children: ReactNode }) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => {
      const params = new URLSearchParams();
      for (const [k, v] of new FormData(form)) if (typeof v === "string" && v) params.set(k, v);
      params.set("f", "1");
      start(() => router.replace(`${action}?${params.toString()}`, { scroll: false }));
    };
    const isSearch = (t: EventTarget | null) => t instanceof HTMLInputElement && t.type === "search";
    const onInput = (e: Event) => {
      if (!isSearch(e.target)) return;
      clearTimeout(timer);
      timer = setTimeout(go, 350);
    };
    const onChange = (e: Event) => {
      if (isSearch(e.target)) return; // handled by onInput
      clearTimeout(timer);
      go();
    };
    const onSubmit = (e: Event) => {
      e.preventDefault();
      clearTimeout(timer);
      go();
    };
    form.addEventListener("input", onInput);
    form.addEventListener("change", onChange);
    form.addEventListener("submit", onSubmit);
    return () => {
      clearTimeout(timer);
      form.removeEventListener("input", onInput);
      form.removeEventListener("change", onChange);
      form.removeEventListener("submit", onSubmit);
    };
  }, [action, router]);

  return (
    <form ref={ref} method="get" action={action} className={className} style={style} aria-busy={pending}>
      <input type="hidden" name="f" value="1" />
      {children}
    </form>
  );
}
