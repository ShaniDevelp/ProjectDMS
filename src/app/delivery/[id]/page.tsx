import { ArrowLeftIcon, MapPinIcon, PhoneIcon, StickyNoteIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DeliveryForm } from "@/components/DeliveryForm";
import { StartRouteButton } from "@/components/StartRouteButton";
import { Badge, Card } from "@/components/ui";
import { DELIVERY_LABEL, DELIVERY_TONE, isOpenDelivery, SHORT_REASONS, type ShortReason } from "@/lib/delivery-meta";
import { fmtMoney, fmtQty } from "@/lib/docs-meta";
import { requireDriver } from "@/server/auth/dal";
import { myStop } from "@/server/delivery";

export const metadata: Metadata = { title: "Delivery · Bayyan" };

export default async function DeliveryStopPage({ params }: PageProps<"/delivery/[id]">) {
  const me = await requireDriver();
  const { id } = await params;
  const stopId = Number(id);
  if (!Number.isInteger(stopId) || stopId <= 0) notFound();
  const s = await myStop(me.id, stopId);
  if (!s) notFound(); // also what another delivery man's stop looks like
  const open = isOpenDelivery(s.status);

  return (
    <div className="max-w-3xl">
      <Link href="/delivery" className="inline-flex h-10 items-center gap-1.5 text-sm font-medium text-primary hover:underline">
        <ArrowLeftIcon className="size-4" /> My deliveries
      </Link>

      <div className="mt-1 mb-4 rounded-xl border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-lg font-semibold tracking-tight break-words">{s.customer}</h1>
          <Badge label={DELIVERY_LABEL[s.status]} tone={DELIVERY_TONE[s.status]} />
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">{[s.owner && `Owner: ${s.owner}`, s.territory, s.address].filter(Boolean).join(" · ") || "No address"}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {s.kind === "invoice" ? `Invoice ${s.invoiceNo ?? ""}` : `Order ${s.soNo ?? ""}`}
          {s.kind === "order" && s.invoiceNo ? ` · invoice ${s.invoiceNo}` : ""}
          {s.kind === "invoice" && s.soNo ? ` · order ${s.soNo}` : ""}
          {s.kind === "order" ? ` · from ${s.warehouse}` : ""}
        </p>
        {s.remarks && (
          <p className="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <StickyNoteIcon className="mt-0.5 size-4 shrink-0" />
            <span>Note from the office: {s.remarks}</span>
          </p>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:flex">
          {s.phone && (
            <a href={`tel:${s.phone}`} className="btn h-11 min-w-0">
              <PhoneIcon /> <span className="truncate">Call · {s.phone}</span>
            </a>
          )}
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([s.customer, s.address].filter(Boolean).join(", "))}`}
            target="_blank"
            rel="noreferrer"
            className="btn h-11"
          >
            <MapPinIcon /> Map
          </a>
        </div>
      </div>

      {s.status === "assigned" ? (
        <div className="rounded-xl border bg-card p-4 shadow-xs">
          <p className="mb-3 text-sm text-muted-foreground">Tap this when you leave with the goods. Then you can record the delivery.</p>
          <StartRouteButton stopId={s.id} className="btn-primary h-12 w-full px-4 text-base sm:w-auto" />
        </div>
      ) : open ? (
        <DeliveryForm id={s.id} kind={s.kind} invoiceNo={s.invoiceNo} balance={s.balance} customer={s.customer} lines={s.lines.map((l) => ({ id: l.id, item: l.item, code: l.code, ppc: l.ppc, planned: l.planned, rate: l.rate }))} />
      ) : (
        <>
          <Card title="Result">
            <ul className="divide-y sm:hidden">
              {s.lines.map((l) => (
                <li key={l.id} className="px-4 py-3">
                  <div className="font-medium text-foreground">{l.item}</div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    <span>Ordered {fmtQty(l.planned, l.ppc)}</span>
                    <span className={l.delivered < l.planned ? "font-medium text-amber-700" : "text-emerald-700"}>Delivered {fmtQty(l.delivered, l.ppc)}</span>
                  </div>
                  {l.reason && <div className="mt-0.5 text-xs text-muted-foreground">{SHORT_REASONS[l.reason as ShortReason] ?? l.reason}</div>}
                </li>
              ))}
            </ul>
            <div className="hidden overflow-x-auto sm:block">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Ordered</th>
                    <th className="num">Delivered</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {s.lines.map((l) => (
                    <tr key={l.id}>
                      <td>{l.item}</td>
                      <td className="num whitespace-nowrap">{fmtQty(l.planned, l.ppc)}</td>
                      <td className={`num whitespace-nowrap ${l.delivered < l.planned ? "font-medium text-amber-700" : "text-emerald-700"}`}>{fmtQty(l.delivered, l.ppc)}</td>
                      <td className="text-xs text-muted-foreground">{l.reason ? (SHORT_REASONS[l.reason as ShortReason] ?? l.reason) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 rounded-xl border bg-card px-4 py-3 text-sm shadow-xs">
            <span className="text-muted-foreground">
              Received <b className="tabular-nums text-emerald-700">{fmtMoney(s.collected)}</b>
              {s.payMethod && <span className="text-muted-foreground/80"> ({s.payMethod})</span>}
            </span>
            {s.note && <span className="basis-full text-foreground/80">Note: {s.note}</span>}
          </div>
        </>
      )}
    </div>
  );
}
