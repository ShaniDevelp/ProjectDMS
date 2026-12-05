/**
 * Date-range filters across the app: one set of quick periods (Today, Yesterday, …) or custom dates.
 * The URL carries `period=<key>` for a quick period, or `from` / `to` for custom dates. Nothing in the URL means Today.
 */

export type PeriodKey = "today" | "yesterday" | "week" | "month" | "all";
export type PeriodPreset = { key: PeriodKey; label: string; from: string; to: string };
/** The range a page shows; `period` is the active quick period, or "custom". */
export type Period = { period: PeriodKey | "custom"; from: string; to: string };

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const one = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Quick periods relative to `t` (today, YYYY-MM-DD). `withAll` adds "All time" (no date limit). */
export function periodPresets(t: string, withAll = false): PeriodPreset[] {
  return [
    { key: "today", label: "Today", from: t, to: t },
    { key: "yesterday", label: "Yesterday", from: addDays(t, -1), to: addDays(t, -1) },
    { key: "week", label: "Last 7 days", from: addDays(t, -6), to: t },
    { key: "month", label: "This month", from: `${t.slice(0, 8)}01`, to: t },
    ...(withAll ? [{ key: "all" as const, label: "All time", from: "", to: "" }] : []),
  ];
}

/**
 * Reads the range from the URL. A known quick period wins; then custom dates; otherwise `fallback` (Today unless the
 * page says otherwise, e.g. "all" for a deep link that filters by something else).
 */
export function resolvePeriod(sp: Record<string, unknown>, t: string, withAll = false, fallback: PeriodKey = "today"): Period {
  const presets = periodPresets(t, withAll);
  const p = presets.find((x) => x.key === one(sp.period));
  if (p) return { period: p.key, from: p.from, to: p.to };
  const f = isDate(one(sp.from)) ? one(sp.from) : "";
  const to = isDate(one(sp.to)) ? one(sp.to) : "";
  if (f || to) {
    const [a, b] = [f || to, to || f];
    return { period: "custom", from: a <= b ? a : b, to: a <= b ? b : a };
  }
  const d = presets.find((x) => x.key === fallback) ?? presets[0];
  return { period: d.key, from: d.from, to: d.to };
}

/** URL params that reproduce a period (for links that keep the current range). */
export function periodParams(p: Period): { period?: string; from?: string; to?: string } {
  return p.period === "custom" ? { from: p.from, to: p.to } : { period: p.period };
}

/** "2026-12-05" → "5 Dec 2026" */
export function fmtDay(x: string) {
  const [y, m, d] = x.split("-").map(Number);
  if (!y || !m || !d) return x;
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}

/** "5 Dec 2026", "1 Dec 2026 – 5 Dec 2026" or "All time". */
export function periodText(p: Period) {
  if (!p.from && !p.to) return "All time";
  return p.from === p.to ? fmtDay(p.from) : `${fmtDay(p.from)} – ${fmtDay(p.to)}`;
}
