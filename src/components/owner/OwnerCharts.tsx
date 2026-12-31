"use client";

import { useState } from "react";
import { fmtMoney, rsShort } from "@/lib/docs-meta";

/** Series colours: slot 1 follows the app's primary, slot 2 is the validated orange (same axis, same unit). */
export const SERIES_1 = "var(--primary)";
export const SERIES_2 = "#f47230";
const GRID = "var(--border)";
const AXIS = "var(--muted-foreground)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-05" → "5 Dec", "2026-12" → "Dec 26". */
export function keyLabel(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return d ? `${d} ${MONTHS[m - 1]}` : `${MONTHS[m - 1]} ${String(y).slice(2)}`;
}

function niceMax(v: number) {
  if (v <= 0) return 1000;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/** Rounded-top column path anchored to the baseline. */
function col(x: number, top: number, w: number, base: number) {
  const h = base - top;
  const r = Math.min(4, w / 2, h);
  return `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${base} Z`;
}

type Point = { key: string; values: number[] };

/**
 * Columns over time. One or two series on one axis (both in rupees), grouped side by side with a 2px gap.
 * Hover (or focus) a slot for the exact figures; a hidden table carries the same numbers for screen readers.
 */
export function Columns({
  data,
  series,
  extra,
  height = 220,
  label,
}: {
  data: Point[];
  series: { name: string; color: string }[];
  /** A figure shown on hover only, e.g. collections next to sales. */
  extra?: { name: string; values: number[] };
  height?: number;
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 760;
  const H = height;
  const padL = 46;
  const padB = 24;
  const padT = 10;
  const plotW = W - padL;
  const plotH = H - padB - padT;
  const base = padT + plotH;
  const max = niceMax(Math.max(0, ...data.flatMap((d) => d.values)));
  const slot = plotW / Math.max(1, data.length);
  const groupW = Math.max(4, Math.min(series.length > 1 ? 34 : 22, slot - 4));
  const barW = series.length > 1 ? Math.max(2, (groupW - 2) / 2) : groupW;
  const y = (v: number) => padT + plotH - (Math.max(0, v) / max) * plotH;
  const ticks = [0, max / 2, max];
  const every = Math.ceil(data.length / 8);
  const h = hover !== null ? data[hover] : null;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill={AXIS}>
              {rsShort(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x0 = padL + i * slot + (slot - groupW) / 2;
          const dim = hover !== null && hover !== i;
          return (
            <g key={d.key} opacity={dim ? 0.35 : 1} style={{ transition: "opacity 150ms ease" }}>
              {d.values.map((v, k) =>
                v > 0 ? <path key={k} d={col(x0 + k * (barW + 2), y(v), barW, base)} fill={series[k]?.color ?? SERIES_1} /> : null,
              )}
              {(i % every === 0 || i === data.length - 1) && (i === data.length - 1 || data.length - 1 - i >= every / 2) && (
                <text x={padL + i * slot + slot / 2} y={H - 6} textAnchor="middle" fontSize={11} fill={AXIS}>
                  {keyLabel(d.key)}
                </text>
              )}
            </g>
          );
        })}
        {data.map((d, i) => (
          <rect
            key={`hit-${d.key}`}
            x={padL + i * slot}
            y={padT}
            width={slot}
            height={plotH}
            fill="transparent"
            tabIndex={0}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            aria-label={`${keyLabel(d.key)}: ${series.map((s, k) => `${s.name} ${fmtMoney(d.values[k])}`).join(", ")}`}
          />
        ))}
        {hover !== null && (
          <line x1={padL + hover * slot + slot / 2} x2={padL + hover * slot + slot / 2} y1={padT} y2={base} stroke={AXIS} strokeOpacity={0.5} strokeDasharray="3 3" pointerEvents="none" />
        )}
      </svg>
      {h && (
        <div
          className="pointer-events-none absolute top-1 z-10 min-w-40 -translate-x-1/2 animate-in rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg fade-in-0 zoom-in-95"
          style={{ left: `${Math.min(86, Math.max(14, ((padL + hover! * slot + slot / 2) / W) * 100))}%` }}
        >
          <div className="mb-1 font-medium">{keyLabel(h.key)}</div>
          {series.map((s, k) => (
            <div key={s.name} className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-sm" style={{ background: s.color }} />
              {s.name}
              <b className="ml-auto pl-3 tabular-nums text-foreground">{fmtMoney(h.values[k])}</b>
            </div>
          ))}
          {extra && (
            <div className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-sm border" />
              {extra.name}
              <b className="ml-auto pl-3 tabular-nums text-foreground">{fmtMoney(extra.values[hover!])}</b>
            </div>
          )}
        </div>
      )}
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th>Period</th>
            {series.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
            {extra && <th>{extra.name}</th>}
          </tr>
        </thead>
        <tbody>
          {data.map((d, i) => (
            <tr key={d.key}>
              <td>{keyLabel(d.key)}</td>
              {d.values.map((v, k) => (
                <td key={k}>{fmtMoney(v)}</td>
              ))}
              {extra && <td>{fmtMoney(extra.values[i])}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Legend for two or more series. */
export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((s) => (
        <span key={s.name} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
          {s.name}
        </span>
      ))}
    </div>
  );
}
