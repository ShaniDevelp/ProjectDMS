"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "@/lib/toast";

type Tone = "success" | "warning" | "error" | "info";

/** Builds a URL that shows a toast after navigating: flashHref("/docs/grn", "GRN deleted"). */
export function flashHref(href: string, msg: string, tone: Tone = "success") {
  const u = new URL(href, "http://x");
  u.searchParams.set("msg", msg);
  if (tone !== "success") u.searchParams.set("tone", tone);
  return `${u.pathname}${u.search}`;
}

/**
 * Turns `?msg=` (plus optional `?tone=` and the legacy `?err=`) into a toast, then removes the params
 * so a refresh doesn't show it again.
 */
export function Flash() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const err = params.get("err");
  const msg = err ?? params.get("msg");
  const tone: Tone = err ? "warning" : ((params.get("tone") as Tone | null) ?? "success");
  const shown = useRef<string | null>(null);

  useEffect(() => {
    if (!msg) return;
    const key = `${pathname}|${tone}|${msg}`;
    if (shown.current === key) return;
    shown.current = key;
    const show = tone === "warning" ? toast.warning : tone === "error" ? toast.error : tone === "info" ? toast.info : toast.success;
    show(msg, { duration: tone === "success" ? 5000 : 9000 });
    const next = new URLSearchParams(params);
    ["msg", "tone", "err"].forEach((k) => next.delete(k));
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [msg, tone, pathname, params, router]);

  return null;
}
