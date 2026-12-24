/**
 * Phone numbers as logins: one stored form per number so "0300-1234567", "+92 300 1234567" and "923001234567"
 * are the same login. Pakistani local numbers (03xx…) become +92…; anything else needs its country code.
 * Returns null when it isn't a phone number.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  if (!/^\+?\d+$/.test(s)) return null;
  if (!s.startsWith("+")) {
    if (/^03\d{9}$/.test(s)) s = `+92${s.slice(1)}`;
    else if (/^3\d{9}$/.test(s)) s = `+92${s}`;
    else if (/^92\d{10}$/.test(s)) s = `+${s}`;
    else return null;
  }
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null;
}

/** "+923001234567" → "0300 1234567" for Pakistani numbers; others unchanged. */
export function formatPhone(p: string | null | undefined): string {
  if (!p) return "";
  const m = p.match(/^\+92(3\d{2})(\d{7})$/);
  return m ? `0${m[1]} ${m[2]}` : p;
}
