import type { ReactNode } from "react";

/** Soft fade on every page change (opacity only, so sticky/fixed bars are not affected). */
export default function Template({ children }: { children: ReactNode }) {
  return <div className="page-in">{children}</div>;
}
