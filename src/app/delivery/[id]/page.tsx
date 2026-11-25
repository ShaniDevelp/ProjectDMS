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

export const metadata: Metadata = { title: "Delivery · DMS" };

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
      <Link href="/delivery" className="text-sm text-sky-700 hover:underline">
        ← My deliveries
      </Link>

      <div className="mb-4 mt-2 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-semibold tracking-tight">{s.customer}</h1>
          <Badge label={DELIVERY_LABEL[s.status]} tone={DELIVERY_TONE[s.status]} />
        </div>
        <p className="mt-0.5 text-sm text-slate-500">{[s.owner && `Owner: ${s.owner}`, s.territory, s.address].filter(Boolean).join(" · ") || "No address"}</p>
        <p className="mt-1 text-xs text-slate-500">
          {s.kind === "invoice" ? `Invoice ${s.invoiceNo ?? ""}` : `Order ${s.soNo ?? ""}`}
          {s.kind === "order" && s.invoiceNo ? ` · invoice ${s.invoiceNo}` : ""}
          {s.kind === "invoice" && s.soNo ? ` · order ${s.soNo}` : ""}
          {s.kind === "order" ? ` · from ${s.warehouse}` : ""}
        </p>
        {s.remarks && <p className="mt-2 rounded-md bg-amber-50 px-3 py-1.5 text-sm text-amber-900">Note from the office: {s.remarks}</p>}
        <div className="mt-3 flex gap-2">
          {s.phone && (
            <a href={`tel:${s.phone}`} className="btn">
              Call · {s.phone}
            </a>
          )}
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([s.customer, s.address].filter(Boolean).join(", "))}`}
            target="_blank"
            rel="noreferrer"
            className="btn"
          >
            Map
          </a>
        </div>
      </div>

      {s.status === "assigned" ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="mb-3 text-sm text-slate-600">Tap this when you leave with the goods. Then you can record the delivery.</p>
          <StartRouteButton stopId={s.id} className="btn-primary w-full px-4 py-3 text-base sm:w-auto" />
        </div>
      ) : open ? (
        <DeliveryForm id={s.id} kind={s.kind} invoiceNo={s.invoiceNo} balance={s.balance} customer={s.customer} lines={s.lines.map((l) => ({ id: l.id, item: l.item, code: l.code, ppc: l.ppc, planned: l.planned, rate: l.rate }))} />
      ) : (
        <>
          <Card title="Result">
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
                    <td className="text-xs text-slate-500">{l.reason ? (SHORT_REASONS[l.reason as ShortReason] ?? l.reason) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm">
            <span className="text-slate-500">
              Received <b className="tabular-nums text-emerald-700">{fmtMoney(s.collected)}</b>
              {s.payMethod && <span className="text-slate-400"> ({s.payMethod})</span>}
            </span>
            {s.note && <span className="basis-full text-slate-600">Note: {s.note}</span>}
          </div>
        </>
      )}
    </div>
  );
}
