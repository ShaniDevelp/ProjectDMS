"use client";

import { Loader2Icon, LocateFixedIcon, MapPinIcon, PencilLineIcon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { MAX_ACCURACY_M, MAX_FIX_AGE_MS, mapsUrl, type GpsFix } from "@/lib/location";
import { cn } from "@/lib/utils";

export type OrderLoc = ({ type: "gps" } & GpsFix) | { type: "manual"; text: string };

/** Ready to send: a fresh enough GPS reading, or some typed text. */
export const locReady = (l: OrderLoc | null) => !!l && (l.type === "manual" ? l.text.trim().length >= 3 : true);

/** A GPS reading about to go stale is read again just before the order is sent. */
export const locStale = (l: OrderLoc | null) => !!l && l.type === "gps" && Date.now() - l.capturedAt > MAX_FIX_AGE_MS - 30_000;

class GpsError extends Error {}

function gpsMessage(e: unknown): string {
  if (e instanceof GpsError) return e.message;
  const code = (e as GeolocationPositionError | null)?.code;
  if (code === 1) return "Location is blocked. In Chrome tap the icon left of the address → Permissions → Location → Allow, then tap again.";
  if (code === 2) return "Location is not available. Turn on the phone's Location (GPS) and tap again.";
  if (code === 3) return "Location took too long. Turn on GPS, step outside if you can, and tap again.";
  return "Couldn't read the location. Tap again.";
}

/**
 * Reads the phone's location right now: high accuracy, never a cached reading. Keeps listening for a few seconds and
 * keeps the most accurate reading, so a rough first fix can improve.
 */
export function readGps(): Promise<GpsFix> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) return reject(new GpsError("This browser can't read the location. Open the app in Chrome."));
    if (!window.isSecureContext) return reject(new GpsError("Location only works on a secure (https) link of the app."));
    let best: GeolocationPosition | null = null;
    let done = false;
    const finish = (err?: unknown) => {
      if (done) return;
      done = true;
      navigator.geolocation.clearWatch(id);
      clearTimeout(timer);
      if (best) resolve({ lat: best.coords.latitude, lng: best.coords.longitude, accuracy: best.coords.accuracy, capturedAt: best.timestamp });
      else reject(err ?? new GpsError("Location took too long. Turn on GPS and tap again."));
    };
    const id = navigator.geolocation.watchPosition(
      (p) => {
        if (!best || p.coords.accuracy < best.coords.accuracy) best = p;
        if (p.coords.accuracy <= 25) finish();
      },
      (e) => finish(e),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
    // Take the best reading so far after a short wait.
    const timer = setTimeout(() => finish(), 12_000);
  });
}

/** Where the salesperson is taking the order: the phone's current location, or a typed one ("Other"). */
export function OrderLocation({ value, onChange, missing }: { value: OrderLoc | null; onChange: (l: OrderLoc | null) => void; missing?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<"gps" | "manual" | null>(value?.type ?? null);

  const locate = async () => {
    setMode("gps");
    setErr(null);
    setBusy(true);
    onChange(null);
    try {
      const fix = await readGps();
      if (fix.accuracy > MAX_ACCURACY_M) {
        setErr(`Location is not accurate enough (±${Math.round(fix.accuracy)} m). Turn on GPS, step outside if you can, and tap again.`);
      } else onChange({ type: "gps", ...fix });
    } catch (e) {
      setErr(gpsMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const card = (on: boolean) =>
    cn(
      "flex items-center gap-2.5 rounded-xl border px-3 py-3 text-left text-sm font-semibold transition-all duration-150",
      on ? "border-sky-500 bg-sky-50 text-sky-800 ring-2 ring-sky-500/20" : missing ? "border-red-300 bg-red-50/40" : "bg-card hover:border-sky-300 hover:bg-muted/40",
    );
  const gps = value?.type === "gps" ? value : null;

  return (
    <div className="space-y-3 p-4">
      <div role="radiogroup" aria-label="Location" className="grid grid-cols-2 gap-2">
        <button type="button" role="radio" aria-checked={mode === "gps"} className={card(mode === "gps")} disabled={busy} onClick={locate}>
          {busy ? <Loader2Icon className="size-5 shrink-0 animate-spin" aria-hidden /> : <LocateFixedIcon className="size-5 shrink-0" aria-hidden />}
          Current location
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={mode === "manual"}
          className={card(mode === "manual")}
          disabled={busy}
          onClick={() => {
            setMode("manual");
            setErr(null);
            onChange({ type: "manual", text: value?.type === "manual" ? value.text : "" });
          }}
        >
          <PencilLineIcon className="size-5 shrink-0" aria-hidden />
          Other
        </button>
      </div>

      {mode === "gps" && busy && <p className="text-sm text-muted-foreground">Getting location…</p>}
      {mode === "gps" && err && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
        </p>
      )}
      {gps && !busy && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <MapPinIcon className="size-4 shrink-0" aria-hidden />
          <span className="font-medium tabular-nums">
            {gps.lat.toFixed(5)}, {gps.lng.toFixed(5)} · ±{Math.round(gps.accuracy)} m
          </span>
          <a href={mapsUrl(gps.lat.toFixed(6), gps.lng.toFixed(6))} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">
            View on map
          </a>
          <button type="button" onClick={locate} className="ml-auto inline-flex items-center gap-1 font-medium hover:underline">
            <RefreshCwIcon className="size-3.5" aria-hidden /> Update
          </button>
        </div>
      )}
      {mode === "manual" && (
        <div>
          <label htmlFor="loc-text" className="label">
            Location <span className="text-destructive">*</span>
          </label>
          <textarea
            id="loc-text"
            rows={2}
            maxLength={300}
            autoFocus
            className={cn("input min-h-16 py-2", missing && !locReady(value) && "border-red-400 bg-red-50/40")}
            value={value?.type === "manual" ? value.text : ""}
            onChange={(e) => onChange({ type: "manual", text: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}
