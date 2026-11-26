"use client";

import { AlertTriangleIcon, ClockIcon, FactoryIcon, FilePlus2Icon, Loader2Icon, PackageXIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { createReorderDraftAction } from "@/app/automation-actions";
import { Badge } from "@/components/ui";
import { docHref, fmtMoney, fmtQty } from "@/lib/docs-meta";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

export type ReorderCardLine = {
  itemId: number;
  code: string;
  name: string;
  ppc: number;
  rate: number;
  stock: number;
  onOrder: number;
  inDraft: number;
  perDay: number;
  daysLeft: number | null;
  qty: number;
  urgency: "out" | "before_arrival" | "low";
};

const URGENCY = {
  out: { label: "Out of stock", tone: "red" as const, icon: PackageXIcon },
  before_arrival: { label: "Runs out before delivery", tone: "red" as const, icon: AlertTriangleIcon },
  low: { label: "Running low", tone: "amber" as const, icon: ClockIcon },
};

const days = (d: number | null) => (d === null ? "—" : d < 1 ? "< 1 day" : `${Math.floor(d)} day${Math.floor(d) === 1 ? "" : "s"}`);
const perDayText = (perDay: number, ppc: number) => (perDay <= 0 ? "not selling" : ppc > 1 && perDay >= ppc ? `${(perDay / ppc).toFixed(1)} ctn/day` : `${perDay.toFixed(perDay < 10 ? 1 : 0)} pcs/day`);

/** One supplier's suggestions: tick items, adjust cartons, then make a draft purchase order. */
export function ReorderSupplierCard({
  supplierId,
  supplier,
  leadDays,
  lines,
  warehouses,
  suppliers,
}: {
  supplierId: number | null;
  supplier: string;
  leadDays: number;
  lines: ReorderCardLine[];
  warehouses: { id: number; name: string }[];
  suppliers: { id: number; name: string }[];
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<Record<number, boolean>>(() => Object.fromEntries(lines.map((l) => [l.itemId, true])));
  // Quantity in cartons for carton items, pieces otherwise.
  const [qty, setQty] = useState<Record<number, string>>(() => Object.fromEntries(lines.map((l) => [l.itemId, String(l.ppc > 1 ? l.qty / l.ppc : l.qty)])));
  const [whId, setWhId] = useState(warehouses.length ? String(warehouses[0].id) : "");
  const [supId, setSupId] = useState(supplierId ? String(supplierId) : "");
  const [pending, setPending] = useState(false);

  const pcs = (l: ReorderCardLine) => Math.max(0, Math.round((Number(qty[l.itemId]) || 0) * (l.ppc > 1 ? l.ppc : 1)));
  const chosen = lines.filter((l) => picked[l.itemId] && pcs(l) > 0);
  const total = useMemo(() => chosen.reduce((s, l) => s + pcs(l) * l.rate, 0), [chosen]); // eslint-disable-line react-hooks/exhaustive-deps
  const allOn = lines.every((l) => picked[l.itemId]);

  async function create() {
    if (!supId) return toast.error("Pick a supplier for these items first.");
    if (!whId) return toast.error("Pick the warehouse where the goods should arrive.");
    if (!chosen.length) return toast.error("Tick at least one item with a quantity.");
    setPending(true);
    const res = await createReorderDraftAction({
      supplierId: Number(supId),
      warehouseId: Number(whId),
      lines: chosen.map((l) => ({ itemId: l.itemId, qty: pcs(l), rate: l.rate })),
    });
    setPending(false);
    if (!res.ok) return toast.error(res.error);
    toast.success(`Draft purchase order ${res.no ?? ""} created`, {
      description: `${chosen.length} item${chosen.length === 1 ? "" : "s"} · ${fmtMoney(total)}. Check it and confirm.`,
      action: res.id ? { label: "Open", onClick: () => router.push(docHref("purchase_order", res.id)) } : undefined,
      duration: 8000,
    });
    router.refresh();
  }

  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
            <FactoryIcon className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="truncate font-semibold">{supplier}</div>
            <div className="text-xs text-muted-foreground">
              {supplierId ? `Delivers in about ${leadDays} day${leadDays === 1 ? "" : "s"}` : "These items were never bought before. Pick who to buy from."} · {lines.length} item
              {lines.length === 1 ? "" : "s"}
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-muted-foreground">Order value</div>
          <div className="font-semibold tabular-nums">{fmtMoney(total)}</div>
        </div>
      </header>

      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th className="w-10">
                <input
                  type="checkbox"
                  aria-label="Tick all"
                  className="size-4 accent-sky-600"
                  checked={allOn}
                  onChange={() => setPicked(Object.fromEntries(lines.map((l) => [l.itemId, !allOn])))}
                />
              </th>
              <th>Item</th>
              <th>Why</th>
              <th className="num">Sells</th>
              <th className="num">In stock</th>
              <th className="num">Lasts</th>
              <th className="num">Already ordered</th>
              <th className="num">Order</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const u = URGENCY[l.urgency];
              const on = !!picked[l.itemId];
              return (
                <tr key={l.itemId} className={cn(!on && "opacity-50")}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Order ${l.name}`}
                      className="size-4 accent-sky-600"
                      checked={on}
                      onChange={() => setPicked((p) => ({ ...p, [l.itemId]: !p[l.itemId] }))}
                    />
                  </td>
                  <td>
                    <div className="font-medium">{l.name}</div>
                    <div className="text-xs text-muted-foreground">{l.code}</div>
                  </td>
                  <td>
                    <Badge label={u.label} tone={u.tone} />
                  </td>
                  <td className="num whitespace-nowrap text-muted-foreground">{perDayText(l.perDay, l.ppc)}</td>
                  <td className={cn("num whitespace-nowrap", l.stock <= 0 && "font-medium text-red-700")}>{fmtQty(l.stock, l.ppc)}</td>
                  <td className={cn("num whitespace-nowrap", l.urgency !== "low" && "font-medium text-red-700")}>{days(l.daysLeft)}</td>
                  <td className="num whitespace-nowrap text-muted-foreground">
                    {l.onOrder > 0 ? fmtQty(l.onOrder, l.ppc) : "—"}
                    {l.inDraft > 0 && <div className="text-[11px] text-amber-700">{fmtQty(l.inDraft, l.ppc)} in a draft</div>}
                  </td>
                  <td className="num">
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        className="input h-8 w-20 text-right"
                        value={qty[l.itemId] ?? ""}
                        onChange={(e) => setQty((q) => ({ ...q, [l.itemId]: e.target.value }))}
                        aria-label={`Quantity of ${l.name}`}
                      />
                      <span className="w-7 text-left text-xs text-muted-foreground">{l.ppc > 1 ? "ctn" : "pcs"}</span>
                    </label>
                  </td>
                  <td className="num whitespace-nowrap font-medium">{on ? fmtMoney(pcs(l) * l.rate) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <footer className="flex flex-wrap items-end justify-between gap-3 border-t bg-muted/30 px-4 py-3">
        <div className="flex flex-wrap gap-3">
          {!supplierId && (
            <label className="grid gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Buy from</span>
              <select className="input h-9 w-48" value={supId} onChange={(e) => setSupId(e.target.value)}>
                <option value="">Choose supplier…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="grid gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Goods arrive at</span>
            <select className="input h-9 w-48" value={whId} onChange={(e) => setWhId(e.target.value)}>
              {warehouses.length === 0 && <option value="">No warehouse yet</option>}
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex items-center gap-2">
          {supplierId && (
            <Link href="/masters/suppliers" className="hidden text-xs text-muted-foreground underline-offset-4 hover:underline sm:inline">
              Change delivery days
            </Link>
          )}
          <button type="button" className="btn-primary" disabled={pending || !chosen.length} onClick={create}>
            {pending ? <Loader2Icon className="animate-spin" /> : <FilePlus2Icon />}
            {pending ? "Creating…" : `Create draft PO (${chosen.length})`}
          </button>
        </div>
      </footer>
    </section>
  );
}
