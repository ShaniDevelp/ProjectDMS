import { MapPinIcon, PencilLineIcon, TriangleAlertIcon } from "lucide-react";
import { mapsUrl } from "@/lib/location";

type Loc = Record<string, unknown>;

/** Where a salesperson took the order: GPS point with a Google Maps link, or the typed location. Nothing for office orders. */
export function OrderLocationView({ loc }: { loc: Loc }) {
  if (loc.loc_type !== "gps" && loc.loc_type !== "manual") return null;
  const at = loc.loc_captured_at ? new Date(String(loc.loc_captured_at)) : null;
  return (
    <div className="space-y-1">
      {loc.loc_type === "gps" ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <MapPinIcon className="size-4 shrink-0 text-emerald-600" aria-hidden />
          <a href={mapsUrl(String(loc.lat), String(loc.lng))} target="_blank" rel="noreferrer" className="text-sky-700 underline-offset-2 hover:underline">
            Open in Google Maps
          </a>
          <span className="text-xs font-normal text-muted-foreground tabular-nums">
            {Number(loc.lat).toFixed(5)}, {Number(loc.lng).toFixed(5)} · ±{String(loc.loc_accuracy_m)} m
            {at && ` · ${at.toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short" })}`}
          </span>
        </div>
      ) : (
        <div className="flex items-start gap-2">
          <PencilLineIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0 break-words">
            <span className="mr-1.5 rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">Manual</span>
            {String(loc.loc_text ?? "")}
          </span>
        </div>
      )}
      {loc.loc_flag ? (
        <div className="flex items-start gap-2 text-sm font-medium text-red-700">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{String(loc.loc_flag)}</span>
        </div>
      ) : null}
    </div>
  );
}
