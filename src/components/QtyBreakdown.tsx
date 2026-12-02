import { fmtQty } from "@/lib/docs-meta";

/**
 * Qty cell for lines that may carry supplier free goods (PO / GRN).
 * `paid` is the charged qty, `free` the scheme pieces on top. With free goods it shows
 * the total first, then how it splits: "10 ctn · 9 ctn paid · + 1 ctn free".
 */
export function QtyBreakdown({ paid, free, ppc, totalLabel = "total" }: { paid: number; free: number; ppc: number; totalLabel?: string }) {
  if (!free) {
    return (
      <>
        <div className="font-medium">{fmtQty(paid, ppc)}</div>
        {ppc > 1 && paid >= ppc && <div className="text-xs text-muted-foreground">{paid} pcs</div>}
      </>
    );
  }
  const total = paid + free;
  return (
    <div className="inline-block text-right leading-snug">
      <div className="font-semibold">
        {fmtQty(total, ppc)} <span className="text-xs font-normal text-muted-foreground">{totalLabel}</span>
      </div>
      <div className="text-xs text-muted-foreground">{fmtQty(paid, ppc)} paid</div>
      <div className="text-xs font-medium text-emerald-700">+ {fmtQty(free, ppc)} free 🎁</div>
      {ppc > 1 && <div className="mt-0.5 border-t pt-0.5 text-[11px] text-muted-foreground">{paid} + {free} = {total} pcs</div>}
    </div>
  );
}

/** Footer note: "90 pcs paid + 10 free = 100 pcs" (in cartons when every line has the same carton size). */
export function freeTotalsText(lines: { paid: number; free: number; ppc: number }[]) {
  const paid = lines.reduce((s, l) => s + l.paid, 0);
  const free = lines.reduce((s, l) => s + l.free, 0);
  const ppcs = new Set(lines.map((l) => l.ppc));
  const one = ppcs.size === 1 ? [...ppcs][0] : 1;
  const f = (x: number) => (one > 1 ? fmtQty(x, one) : `${x} pcs`);
  return { paid: f(paid), free: f(free), total: f(paid + free) };
}
