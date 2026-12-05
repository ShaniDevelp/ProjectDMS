import { useId } from "react";

/** The brand name, in one place. */
export const BRAND = "Bayyan";

/**
 * Bayyan mark (same as the LangMaster brand): violet rounded square with rising bars and the nuqta of ب.
 * Inline SVG so it stays crisp at any size; the gradient id is unique per use.
 */
export function BayyanMark({ size = 32, className }: { size?: number; className?: string }) {
  const id = `bayyan-${useId().replace(/:/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label={BRAND} className={className}>
      <defs>
        <linearGradient id={id} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7C63F7" />
          <stop offset="1" stopColor="#4D2EC9" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="18" fill={`url(#${id})`} />
      <g fill="#FFFFFF">
        <rect x="16" y="24" width="6" height="16" rx="3" />
        <rect x="25" y="18" width="6" height="28" rx="3" />
        <rect x="34" y="22" width="6" height="20" rx="3" />
        <rect x="43" y="17" width="6" height="30" rx="3" />
      </g>
      <circle cx="46" cy="51" r="2.5" fill="#FFFFFF" fillOpacity="0.9" />
    </svg>
  );
}
