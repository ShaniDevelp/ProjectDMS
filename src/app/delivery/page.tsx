import { ChevronRightIcon, MapPinIcon, PackageIcon, PhoneIcon, TruckIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/AutoRefresh";
import { StartRouteButton } from "@/components/StartRouteButton";
import { Badge } from "@/components/ui";
import { DELIVERY_LABEL, DELIVERY_TONE } from "@/lib/delivery-meta";
import { fmtMoney } from "@/lib/docs-meta";
import { requireDriver } from "@/server/auth/dal";
import { myStops } from "@/server/delivery";

export const metadata: Metadata = { title: "My deliveries · Bayyan" };

const mapHref = (name: string, address: string | null) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([name, address].filter(Boolean).join(", "))}`;

function MiniStat({ label, value, sub, green }: { label: string; value: string; sub?: string; green?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border bg-card px-3 py-2.5 shadow-xs">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className={`break-words text-lg font-semibold tabular-nums sm:text-xl ${green ? "text-emerald-700" : "text-foreground"}`}>{value}</div>
      {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

export default async function DeliveryHome() {
  const me = await requireDriver();
  const s = await myStops(me.id);

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={30} />
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Hi {me.name.split(" ")[0]}</h1>
        <p className="text-sm text-muted-foreground">
          {s.open.length ? `${s.open.length} stop${s.open.length === 1 ? "" : "s"} to deliver` : "Nothing to deliver right now"}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <MiniStat label="To deliver" value={String(s.open.length)} sub={fmtMoney(s.toCollect)} />
        <MiniStat label="Done today" value={String(s.done.length)} />
        <MiniStat label="Collected today" value={fmtMoney(s.collectedToday)} green />
      </div>

      {s.open.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          <TruckIcon className="size-8 text-muted-foreground/60" />
          No stops assigned to you. New ones appear here by themselves when your administrator assigns them.
        </div>
      ) : (
        <ul className="space-y-3">
          {s.open.map((x, i) => (
            <li key={x.id} className="rounded-xl border bg-card p-4 shadow-xs">
              <div className="flex items-start gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground text-sm font-semibold text-background">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="min-w-0 truncate font-semibold text-foreground">{x.customer}</h2>
                    <Badge label={DELIVERY_LABEL[x.status]} tone={DELIVERY_TONE[x.status]} />
                  </div>
                  <p className="mt-0.5 flex items-start gap-1 text-sm text-muted-foreground">
                    <MapPinIcon className="mt-0.5 size-3.5 shrink-0" />
                    <span className="min-w-0">{[x.territory, x.address].filter(Boolean).join(" · ") || "No address"}</span>
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground">
                    <PackageIcon className="size-3.5 shrink-0" />
                    {x.kind === "invoice" ? `Invoice ${x.invoiceNo ?? ""}` : x.soNo} · {x.items} item{x.items === 1 ? "" : "s"} · {x.pieces} pcs · <b className="text-foreground">{fmtMoney(x.amount)}</b>
                  </p>
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                {x.status === "assigned" ? (
                  <StartRouteButton stopId={x.id} grow className="btn-primary h-12 text-base" />
                ) : (
                  <Link href={`/delivery/${x.id}`} className="btn-primary h-12 flex-1 text-base">
                    Deliver <ChevronRightIcon />
                  </Link>
                )}
                {x.phone && (
                  <a href={`tel:${x.phone}`} className="btn h-12 px-3.5" aria-label={`Call ${x.customer}`}>
                    <PhoneIcon /> <span className="hidden min-[400px]:inline">Call</span>
                  </a>
                )}
                <a href={mapHref(x.customer, x.address)} target="_blank" rel="noreferrer" className="btn h-12 px-3.5" aria-label={`Map to ${x.customer}`}>
                  <MapPinIcon /> <span className="hidden min-[400px]:inline">Map</span>
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}

      {s.done.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-foreground">Done today</h2>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
            {s.done.map((x) => (
              <li key={x.id}>
                <Link href={`/delivery/${x.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50 active:bg-muted">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-foreground">{x.customer}</div>
                    <div className="text-xs text-muted-foreground">
                      {x.kind === "invoice" ? x.invoiceNo : x.soNo}
                      {x.kind === "order" && x.invoiceNo ? ` · ${x.invoiceNo}` : ""}
                    </div>
                  </div>
                  <div className="text-right">
                    <Badge label={DELIVERY_LABEL[x.status]} tone={DELIVERY_TONE[x.status]} />
                    {x.collected > 0 && <div className="mt-0.5 text-xs font-medium text-emerald-700">{fmtMoney(x.collected)} received</div>}
                  </div>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
