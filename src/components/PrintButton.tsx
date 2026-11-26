"use client";

import { PrinterIcon } from "lucide-react";

export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button type="button" className="btn no-print" onClick={() => window.print()}>
      <PrinterIcon />
      {label}
    </button>
  );
}
