/** "Rs 12,345" (no decimals unless there are paisa). */
export function money(v: number) {
  const r = Math.round(v * 100) / 100;
  return `Rs ${r.toLocaleString("en-PK", { maximumFractionDigits: Number.isInteger(r) ? 0 : 2 })}`;
}

/** "2 ctn + 3 pcs" */
export function qty(pcs: number, perCtn: number) {
  if (perCtn <= 1) return `${pcs} pcs`;
  const sign = pcs < 0 ? "-" : "";
  const a = Math.abs(pcs);
  const c = Math.floor(a / perCtn);
  const p = a % perCtn;
  if (!c) return `${sign}${p} pcs`;
  return p ? `${sign}${c} ctn + ${p} pcs` : `${sign}${c} ctn`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-05" → "5 Dec 2026" */
export function date(iso: string | null | undefined) {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "5 Dec, 3:40 PM" */
export function dateTime(iso: string) {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return iso;
  const h = t.getHours();
  return `${t.getDate()} ${MONTHS[t.getMonth()]}, ${h % 12 || 12}:${String(t.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
