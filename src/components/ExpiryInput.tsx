"use client";

import { useState } from "react";
import { fmtExpiry, parseExpiry } from "@/lib/expiry";
import { cn } from "@/lib/utils";

/** Month/year expiry box. `value` / `onChange` use YYYY-MM-DD (last day of the month); "" while incomplete. */
export function ExpiryInput({
  value,
  onChange,
  className,
  invalid,
  ...rest
}: {
  value: string;
  onChange: (iso: string) => void;
  className?: string;
  invalid?: boolean;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(() => fmtExpiry(value));
  const [prev, setPrev] = useState(value);
  if (value !== prev) {
    setPrev(value);
    if (parseExpiry(text) !== value) setText(fmtExpiry(value));
  }
  const type = (raw: string) => {
    let t = raw.replace(/[^\d/]/g, "");
    // Typing "05" → "05/"; "5/" → "05/".
    if (/^\d\/$/.test(t)) t = `0${t}`;
    else if (/^\d{2}$/.test(t) && t.length > text.length) t = `${t}/`;
    else if (/^\d{3,}$/.test(t)) t = `${t.slice(0, 2)}/${t.slice(2)}`;
    t = t.slice(0, 7);
    setText(t);
    onChange(parseExpiry(t));
  };
  const bad = invalid || (text.length > 0 && !parseExpiry(text));
  return (
    <input
      {...rest}
      className={cn("input tabular-nums", bad && "border-red-400 bg-red-50", className)}
      aria-invalid={bad || undefined}
      inputMode="numeric"
      placeholder="MM/YYYY"
      value={text}
      onChange={(e) => type(e.target.value)}
      onBlur={() => {
        const iso = parseExpiry(text);
        if (iso) setText(fmtExpiry(iso));
      }}
    />
  );
}
