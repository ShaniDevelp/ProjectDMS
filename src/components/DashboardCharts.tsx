"use client";

import { useState } from "react";
import { fmtMoney, rsShort } from "@/lib/docs-meta";

/** Chart colours (validated: series-1 blue on the light surface passes contrast + lightness checks). */
const SERIES = "var(--primary)";
/** Grid + axis text follow the theme tokens (light and dark). */
const GRID = "var(--border)";
const AXIS = "var(--muted-foreground)";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayLabel = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
};

/** Round the top of the axis to a friendly number. */
function niceMax(v: number) {
  if (v <= 0) return 1000;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/**
 * Daily sales, last 30 days. One series (sales) as columns; hover shows the day's sales and cash collected.
 * Thin columns with a 2px gap, rounded tops anchored to the baseline, recessive grid.
 */
export function SalesColumns({
  data,
  labels = { main: "Sales", other: "Collected" },
}: {
  data: { day: string; sales: number; collected: number }[];
  /** Names of the bar series and of the second figure shown on hover. */
  labels?: { main: string; other: string };
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 200;
  const padL = 44;
  const padB = 22;
  const padT = 8;
  const plotW = W - padL;
  const plotH = H - padB - padT;
  const max = niceMax(Math.max(...data.map((d) => d.sales), 0));
  const slot = plotW / Math.max(1, data.length);
  const barW = Math.max(3, Math.min(18, slot - 2));
  const y = (v: number) => padT + plotH - (v / max) * plotH;
  const ticks = [0, max / 2, max];
  const h = hover !== null ? data[hover] : null;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${labels.main} per day, last 30 days`} onMouseLeave={() => setHover(null)}>
        {/* grid + y labels */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill={AXIS}>
              {rsShort(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = padL + i * slot + (slot - barW) / 2;
          const top = y(d.sales);
          const hgt = padT + plotH - top;
          const r = Math.min(4, barW / 2, hgt);
          const dim = hover !== null && hover !== i;
          return (
            <g key={d.day}>
              {d.sales > 0 && (
                <path
                  d={`M${x},${padT + plotH} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${padT + plotH} Z`}
                  fill={SERIES}
                  opacity={dim ? 0.35 : 1}
                  style={{ transition: "opacity 150ms ease" }}
                />
              )}
              {/* x labels: every 7th day + today */}
              {((i % 7 === 0 && i < data.length - 4) || i === data.length - 1) && (
                <text x={i === data.length - 1 ? x + barW : x + barW / 2} y={H - 6} textAnchor={i === data.length - 1 ? "end" : "middle"} fontSize={11} fill={AXIS}>
                  {i === data.length - 1 ? "Today" : dayLabel(d.day)}
                </text>
              )}
              {/* hit target: the whole column, bigger than the mark */}
              <rect x={padL + i * slot} y={padT} width={slot} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${dayLabel(d.day)}: ${labels.main} ${fmtMoney(d.sales)}, ${labels.other} ${fmtMoney(d.collected)}`} />
            </g>
          );
        })}
        {hover !== null && <line x1={padL + hover * slot + slot / 2} x2={padL + hover * slot + slot / 2} y1={padT} y2={padT + plotH} stroke={AXIS} strokeOpacity={0.6} strokeDasharray="3 3" pointerEvents="none" />}
      </svg>
      {h && (
        <div
          className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 animate-in rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg fade-in-0 zoom-in-95"
          style={{ left: `${Math.min(88, Math.max(12, ((padL + hover! * slot + slot / 2) / W) * 100))}%` }}
        >
          <div className="mb-1 font-medium">{dayLabel(h.day)}</div>
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-sm" style={{ background: SERIES }} />
            {labels.main} <b className="ml-auto pl-3 tabular-nums text-foreground">{fmtMoney(h.sales)}</b>
          </div>
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-sm border" />
            {labels.other} <b className="ml-auto pl-3 tabular-nums text-foreground">{fmtMoney(h.collected)}</b>
          </div>
        </div>
      )}
      {/* table view for screen readers */}
      <table className="sr-only">
        <caption>{labels.main} and {labels.other} per day</caption>
        <thead>
          <tr>
            <th>Day</th>
            <th>{labels.main}</th>
            <th>{labels.other}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.day}>
              <td>{d.day}</td>
              <td>{fmtMoney(d.sales)}</td>
              <td>{fmtMoney(d.collected)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
