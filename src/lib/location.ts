/** Order location rules, shared by the order form (phone) and the server (which has the final say). */

/** A GPS reading older than this is refused: it must be taken while placing the order. */
export const MAX_FIX_AGE_MS = 2 * 60_000;
/** Phone clocks drift a little; a reading this far "in the future" is still accepted. */
export const MAX_CLOCK_SKEW_MS = 60_000;
/** Worse accuracy than this (metres) is refused. */
export const MAX_ACCURACY_M = 100;
/** An order further than this from the shop's saved location is flagged. */
export const FAR_FROM_SHOP_M = 300;

/** Rough box around Pakistan. */
const BOUNDS = { minLat: 23.5, maxLat: 37.2, minLng: 60.8, maxLng: 77.9 };

export type GpsFix = { lat: number; lng: number; accuracy: number; capturedAt: number };

/** Why a GPS reading can't be used, or null when it is fine. `now` is the server clock (ms). */
export function gpsProblem(fix: GpsFix, now: number): string | null {
  const { lat, lng, accuracy, capturedAt } = fix;
  if (![lat, lng, accuracy, capturedAt].every(Number.isFinite)) return "The location reading is not valid. Tap “Current location” again.";
  if (lat < BOUNDS.minLat || lat > BOUNDS.maxLat || lng < BOUNDS.minLng || lng > BOUNDS.maxLng) return "The location is outside Pakistan. Tap “Current location” again.";
  if (accuracy <= 0 || accuracy > MAX_ACCURACY_M)
    return `Location is not accurate enough (±${Math.round(accuracy)} m). Turn on GPS, step outside if you can, and tap “Current location” again.`;
  if (capturedAt > now + MAX_CLOCK_SKEW_MS) return "The location time is wrong. Check the phone's date and time, then tap “Current location” again.";
  if (now - capturedAt > MAX_FIX_AGE_MS) return "The location is too old. Tap “Current location” again before placing the order.";
  return null;
}

/** Metres between two points (haversine). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Real GPS readings almost never land on 3 decimals or fewer in both directions. */
export const looksRound = (lat: number, lng: number) =>
  [lat, lng].every((x) => Math.abs(x * 1000 - Math.round(x * 1000)) < 1e-6);

export const fmtDistance = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

/** Google Maps link for a point (no API key needed). */
export const mapsUrl = (lat: number | string, lng: number | string) => `https://www.google.com/maps?q=${lat},${lng}`;
