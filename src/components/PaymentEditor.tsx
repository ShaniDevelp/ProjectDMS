"use client";

import { useState, useTransition } from "react";
import { recordPaymentAction, setActiveAction } from "@/app/super/actions";

/** One business on /super: record a payment (turns it on and extends it) or switch it on/off. */
export function PaymentEditor({ id, active, plan }: { id: number; active: boolean; plan: string }) {
  const [p, setPlan] = useState(plan === "starter" || plan === "growth" || plan === "scale" ? plan : "growth");
  const [months, setMonths] = useState(1);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      setError("");
      const r = await fn();
      if (!r.ok) setError(r.error);
    });

  const sel = "h-8 rounded-md border bg-background px-1.5 text-xs";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <select value={p} onChange={(e) => setPlan(e.target.value)} className={sel} aria-label="Plan">
        <option value="starter">Starter</option>
        <option value="growth">Growth</option>
        <option value="scale">Scale</option>
      </select>
      <select value={months} onChange={(e) => setMonths(Number(e.target.value))} className={sel} aria-label="Months">
        {[1, 3, 6, 12].map((m) => (
          <option key={m} value={m}>
            {m} {m === 1 ? "month" : "months"}
          </option>
        ))}
      </select>
      <button type="button" disabled={pending} onClick={() => run(() => recordPaymentAction({ id, plan: p, months }))} className="h-8 rounded-md bg-emerald-600 px-2.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40">
        Paid
      </button>
      <button type="button" disabled={pending} onClick={() => run(() => setActiveAction({ id, active: !active }))} className="h-8 rounded-md border px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-40">
        {active ? "Disable" : "Enable"}
      </button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
