import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { StartRouteButton } from "@/components/StartRouteButton";
import { Badge } from "@/components/ui";
import { DELIVERY_LABEL, DELIVERY_TONE } from "@/lib/delivery-meta";
import { fmtMoney } from "@/lib/docs-meta";
import { requireDriver } from "@/server/auth/dal";
import { myStops } from "@/server/delivery";

export const metadata: Metadata = { title: "My deliveries · DMS" };

const mapHref = (name: string, address: string | null) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([name, address].filter(Boolean).join(", "))}`;

export default async function DeliveryHome() {
  const me = await requireDriver();
  const s = await myStops(me.id);

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={30} />
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Hi {me.name.split(" ")[0]}</h1>
        <p className="text-sm text-slate-500">
          {s.open.length ? `${s.open.length} stop${s.open.length === 1 ? "" : "s"} to deliver` : "Nothing to deliver right now"}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
          <div className="text-xs text-slate-500">To deliver</div>
          <div className="text-xl font-semibold tabular-nums">{s.open.length}</div>
          <div className="text-xs text-slate-400">{fmtMoney(s.toCollect)}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
          <div className="text-xs text-slate-500">Done today</div>
          <div className="text-xl font-semibold tabular-nums">{s.done.length}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
          <div className="text-xs text-slate-500">Collected today</div>
          <div className="break-words text-lg font-semibold tabular-nums text-emerald-700 sm:text-xl">{fmtMoney(s.collectedToday)}</div>
        </div>
      </div>


      {s.open.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
          No stops assigned to you. New ones appear here by themselves when your administrator assigns them.
        </div>
      ) : (
        <ul className="space-y-3">
          {s.open.map((x, i) => (
            <li key={x.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate font-semibold text-slate-900">{x.customer}</h2>
                    <Badge label={DELIVERY_LABEL[x.status]} tone={DELIVERY_TONE[x.status]} />
                  </div>
                  <p className="mt-0.5 text-sm text-slate-500">{[x.territory, x.address].filter(Boolean).join(" · ") || "No address"}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {x.kind === "invoice" ? `Invoice ${x.invoiceNo ?? ""}` : x.soNo} · {x.items} item{x.items === 1 ? "" : "s"} · {x.pieces} pcs · <b className="text-slate-800">{fmtMoney(x.amount)}</b>
                  </p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {x.status === "assigned" ? (
                  <StartRouteButton stopId={x.id} className="btn-primary flex-1 py-2.5 text-base" />
                ) : (
                  <Link href={`/delivery/${x.id}`} className="btn-primary flex-1 py-2.5 text-center text-base">
                    Deliver
                  </Link>
                )}
                {x.phone && (
                  <a href={`tel:${x.phone}`} className="btn py-2.5">
                    Call
                  </a>
                )}
                <a href={mapHref(x.customer, x.address)} target="_blank" rel="noreferrer" className="btn py-2.5">
                  Map
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}

      {s.done.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-700">Done today</h2>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {s.done.map((x) => (
              <li key={x.id}>
                <Link href={`/delivery/${x.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-slate-900">{x.customer}</div>
                    <div className="text-xs text-slate-500">
                      {x.kind === "invoice" ? x.invoiceNo : x.soNo}
                      {x.kind === "order" && x.invoiceNo ? ` · ${x.invoiceNo}` : ""}
                    </div>
                  </div>
                  <div className="text-right">
                    <Badge label={DELIVERY_LABEL[x.status]} tone={DELIVERY_TONE[x.status]} />
                    {x.collected > 0 && <div className="mt-0.5 text-xs font-medium text-emerald-700">{fmtMoney(x.collected)} received</div>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
