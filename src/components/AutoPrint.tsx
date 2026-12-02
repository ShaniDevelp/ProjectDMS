"use client";

import { useEffect } from "react";

/** Opens the browser's print dialog once the page has rendered (used by "Print report" links that add ?print=1). */
export function AutoPrint() {
  useEffect(() => {
    const t = setTimeout(() => window.print(), 300);
    return () => clearTimeout(t);
  }, []);
  return null;
}
