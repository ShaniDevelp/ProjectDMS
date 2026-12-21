"use client";

import { PackagePlusIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { GroupRows } from "@/app/masters/[kind]/GroupRows";
import { Checkbox } from "@/components/ui/checkbox";
import { docHref, fmtQty } from "@/lib/docs-meta";
import type { ShortLine } from "@/server/queries";

/** Sales-order lines the stock can't cover, by order; the ticked ones go into one purchase order. */
export function ShortStock({ lines }: { lines: ShortLine[] }) {
  const [picked, setPicked] = useState<Set<number>>(() => new Set(lines.map((l) => l.lineId)));
  const orders = useMemo(() => {
    const m = new Map<number, ShortLine[]>();
    for (const l of lines) m.set(l.soId, [...(m.get(l.soId) ?? []), l]);
    return [...m.values()];
  }, [lines]);

  const chosen = lines.filter((l) => picked.has(l.lineId));
  const need = new Map<number, number>();
  for (const l of chosen) need.set(l.itemId, (need.get(l.itemId) ?? 0) + l.short);
  const poHref = need.size ? `${docHref("purchase_order")}/new?add=${[...need].map(([id, q]) => `${id}:${q}`).join(",")}&short=1` : null;

  const toggle = (ids: number[], on: boolean) =>
    setPicked((p) => {
      const next = new Set(p);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const allOn = chosen.length === lines.length;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2.5">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox checked={allOn ? true : chosen.length ? "indeterminate" : false} onCheckedChange={(c) => toggle(lines.map((l) => l.lineId), c === true)} />
          Select all
        </label>
        <span className="text-xs text-muted-foreground">
          {chosen.length} line{chosen.length === 1 ? "" : "s"} · {need.size} item{need.size === 1 ? "" : "s"}
        </span>
        {poHref ? (
          <Link href={poHref} className="btn-primary ml-auto">
            <PackagePlusIcon /> Add stock
          </Link>
        ) : (
          <button type="button" className="btn-primary ml-auto" disabled>
            <PackagePlusIcon /> Add stock
          </button>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-8" />
              <th>Item</th>
              <th className="num">Ordered</th>
              <th className="num">In stock</th>
              <th className="num">On PO</th>
              <th className="num">Short</th>
            </tr>
          </thead>
          {orders.map((ls) => {
            const o = ls[0];
            return (
              <GroupRows key={o.soId} label={[o.no, o.customer, o.rep].filter(Boolean).join(" · ")} count={ls.length} colSpan={6}>
                {ls.map((l) => (
                  <tr key={l.lineId}>
                    <td>
                      <Checkbox aria-label={`${o.no} ${l.item}`} checked={picked.has(l.lineId)} onCheckedChange={(c) => toggle([l.lineId], c === true)} />
                    </td>
                    <td>
                      <Link href={docHref("sales_order", o.soId)} className="font-medium hover:underline">
                        {l.item}
                      </Link>
                      {l.code && <div className="text-xs text-muted-foreground">{l.code}</div>}
                    </td>
                    <td className="num">{fmtQty(l.need, l.pcsPerCarton)}</td>
                    <td className="num">{fmtQty(l.stock, l.pcsPerCarton)}</td>
                    <td className="num">{l.onPo ? fmtQty(l.onPo, l.pcsPerCarton) : "—"}</td>
                    <td className="num font-semibold text-red-600">{fmtQty(l.short, l.pcsPerCarton)}</td>
                  </tr>
                ))}
              </GroupRows>
            );
          })}
        </table>
      </div>
    </>
  );
}
