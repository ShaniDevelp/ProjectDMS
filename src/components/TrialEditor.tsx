"use client";

import { useState, useTransition } from "react";
import { setTrialEndAction } from "@/app/super/actions";

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Trial end date of one business: type a date, or add days to what it has now. */
export function TrialEditor({ id, current }: { id: number; current: string }) {
  const [date, setDate] = useState(current);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const save = (d: string) =>
    start(async () => {
      setError("");
      const r = await setTrialEndAction({ id, date: d });
      if (!r.ok) setError(r.error);
    });

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-xs" aria-label="Trial ends" />
      <button type="button" disabled={pending || !date || date === current} onClick={() => save(date)} className="h-8 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground disabled:opacity-40">
        Save
      </button>
      {[7, 30].map((n) => (
        <button
          key={n}
          type="button"
          disabled={pending}
          onClick={() => {
            const d = addDays(date || current, n);
            setDate(d);
            save(d);
          }}
          className="h-8 rounded-md border px-2 text-xs font-medium hover:bg-muted disabled:opacity-40"
        >
          +{n}d
        </button>
      ))}
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
