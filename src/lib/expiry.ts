/**
 * Expiry is entered as month + year (MM/YYYY), as printed on packs.
 * It is stored as the last day of that month so "soonest expiry first" and expiry warnings keep working.
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** Last day of the month, as YYYY-MM-DD. */
export function monthEnd(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(last)}`;
}

/** "05/27", "5/2027", "052027", "2027-05" → "2027-05-31"; anything else → "". */
export function parseExpiry(text: string): string {
  const t = text.trim();
  let m = /^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/.exec(t);
  if (m) return valid(Number(m[1]), Number(m[2]));
  m = /^(\d{1,2})\s*[/.\-\s]\s*(\d{2}|\d{4})$/.exec(t) ?? /^(\d{2})(\d{2}|\d{4})$/.exec(t);
  if (!m) return "";
  const y = Number(m[2]);
  return valid(y < 100 ? 2000 + y : y, Number(m[1]));
}
const valid = (y: number, mo: number) => (mo >= 1 && mo <= 12 && y >= 2000 && y <= 2099 ? monthEnd(y, mo) : "");

/** "2027-05-31" → "05/2027". */
export function fmtExpiry(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})/.exec(String(iso ?? ""));
  return m ? `${m[2]}/${m[1]}` : "";
}
