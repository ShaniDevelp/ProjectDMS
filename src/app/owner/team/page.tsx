import { AwardIcon, BanknoteIcon, ClipboardListIcon, MapPinnedIcon, TrophyIcon, TruckIcon, UserCogIcon, UsersIcon, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { Columns, SERIES_1 } from "@/components/owner/OwnerCharts";
import { Empty, Initials, Kpi, Meter, money, OwnerHeader, Panel, pct, Rank, rs } from "@/components/owner/OwnerKit";
import { Badge } from "@/components/ui";
import { fmtDay } from "@/lib/period";
import { cn } from "@/lib/utils";
import { requireOwner } from "@/server/auth/dal";
import { ownerTeam, resolveOwnerPeriod } from "@/server/owner";

export const metadata: Metadata = { title: "Team · Bayyan" };

function ago(iso: string | null) {
  if (!iso) return "Never";
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 1) return "Just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} days ago` : fmtDay(iso.slice(0, 10));
}

const mins = (v: number | null) => (v === null ? "—" : v < 60 ? `${Math.round(v)} min` : `${(v / 60).toFixed(1)} h`);

function Star({ icon: Icon, title, name, value, tone }: { icon: LucideIcon; title: string; name: string | null; value: string; tone: string }) {
  return (
    <div className="flex items-center gap-3.5 rounded-xl border bg-card px-4 py-4 shadow-xs">
      <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-full", tone)} aria-hidden>
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <div className="text-xs font-medium text-muted-foreground">{title}</div>
        <div className={cn("truncate text-base font-semibold", !name && "text-muted-foreground")}>{name ?? "No one yet"}</div>
        {name && <div className="truncate text-xs text-muted-foreground tabular-nums">{value}</div>}
      </div>
    </div>
  );
}

export default async function OwnerTeamPage({ searchParams }: PageProps<"/owner/team">) {
  const me = await requireOwner();
  const p = resolveOwnerPeriod(await searchParams);
  const t = await ownerTeam(p, me.distributorId);

  const reps = [...t.reps].filter((r) => r.active || r.orders || r.sales).sort((a, b) => b.orderValue - a.orderValue || b.sales - a.sales);
  const best = <K extends "orderValue" | "collected">(k: K) => [...reps].sort((a, b) => b[k] - a[k]).find((r) => r[k] > 0) ?? null;
  const topSeller = best("orderValue");
  const topCollector = best("collected");
  const widest = [...reps].filter((r) => r.shops > 0 && r.shopsOrdered > 0).sort((a, b) => b.shopsOrdered / b.shops - a.shopsOrdered / a.shops)[0] ?? null;
  const riders = t.riders.filter((r) => r.status !== "disabled" || r.assigned);
  const topRider = [...riders].sort((a, b) => b.delivered + b.partial - (a.delivered + a.partial)).find((r) => r.delivered + r.partial > 0) ?? null;

  const booked = reps.reduce((a, r) => a + r.orderValue, 0);
  const orders = reps.reduce((a, r) => a + r.orders, 0);
  const stops = riders.reduce((a, r) => a + r.assigned, 0);
  const done = riders.reduce((a, r) => a + r.delivered + r.partial, 0);
  const pendingCash = riders.reduce((a, r) => a + r.pending, 0);
  const lateCash = riders.reduce((a, r) => a + r.late, 0);

  return (
    <div className="space-y-5">
      <OwnerHeader title="Team performance" path="/owner/team" period={p} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Kpi label="Salespeople" icon={UsersIcon} value={String(t.headcount.salesperson)} />
        <Kpi label="Delivery riders" icon={TruckIcon} tone="amber" value={String(t.headcount.delivery)} />
        <Kpi label="Office staff" icon={UserCogIcon} tone="sky" value={String(t.headcount.admin)} sub={t.headcount.neverSignedIn ? <span className="text-amber-700">{t.headcount.neverSignedIn} invites not used</span> : undefined} />
        <Kpi label="Orders booked" icon={ClipboardListIcon} value={String(orders)} sub={<span className="text-muted-foreground">{money(booked)}</span>} />
        <Kpi
          label="Stops delivered"
          icon={TruckIcon}
          tone="green"
          value={`${done} / ${stops}`}
          sub={<span className="text-muted-foreground">{stops ? `${pct(done, stops).toFixed(0)}% done` : "No stops"}</span>}
        />
        <Kpi
          label="Cash with riders"
          icon={BanknoteIcon}
          tone={lateCash ? "red" : "green"}
          value={money(pendingCash)}
          valueTone={lateCash ? "red" : undefined}
          sub={lateCash ? <span className="font-medium text-red-700">{lateCash} stops late</span> : <span className="text-emerald-700">Nothing late</span>}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Star icon={TrophyIcon} title="Top seller" name={topSeller?.name ?? null} value={topSeller ? `${money(topSeller.orderValue)} booked` : ""} tone="bg-amber-100 text-amber-700" />
        <Star icon={BanknoteIcon} title="Top collector" name={topCollector?.name ?? null} value={topCollector ? `${money(topCollector.collected)} collected` : ""} tone="bg-emerald-100 text-emerald-700" />
        <Star
          icon={MapPinnedIcon}
          title="Widest reach"
          name={widest?.name ?? null}
          value={widest ? `${widest.shopsOrdered} of ${widest.shops} shops ordered` : ""}
          tone="bg-sky-100 text-sky-700"
        />
        <Star icon={AwardIcon} title="Top rider" name={topRider?.name ?? null} value={topRider ? `${topRider.delivered + topRider.partial} stops delivered` : ""} tone="bg-violet-100 text-violet-700" />
      </div>

      {/* ───── Salespeople ───── */}
      <Panel title="Salespeople">
        {reps.length === 0 ? (
          <Empty text="No salespeople yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr className="[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium [&>th]:whitespace-nowrap">
                  <th className="text-left">Salesperson</th>
                  <th className="w-48 text-left">Booked</th>
                  <th className="text-right">Billed</th>
                  <th className="text-right">Collected</th>
                  <th className="w-40 text-left">Shops reached</th>
                  <th className="text-right">Overdue in area</th>
                  <th className="text-right">Last order</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {reps.map((r, i) => {
                  const reach = pct(r.shopsOrdered, r.shops);
                  const m = pct(r.profit, r.sales);
                  const topBooked = reps[0]?.orderValue || 1;
                  return (
                    <tr key={r.id} className={cn("align-top [&>td]:px-4 [&>td]:py-3.5 hover:bg-muted/30", !r.active && "opacity-60")}>
                      <td>
                        <div className="flex items-center gap-3">
                          <Rank i={i} />
                          <Initials name={r.name} className="size-9" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-medium">
                              <span className="truncate">{r.name}</span>
                              {!r.active && <Badge label="Inactive" tone="gray" />}
                            </div>
                            <div className="max-w-52 truncate text-xs text-muted-foreground">{r.areas ?? "No area"}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="font-semibold tabular-nums">{money(r.orderValue)}</div>
                        <div className="mt-1.5">
                          <Meter value={(r.orderValue / topBooked) * 100} />
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground tabular-nums">
                          {r.orders} {r.orders === 1 ? "order" : "orders"}
                          {r.orders > 0 && ` · avg ${rs(r.orderValue / r.orders)}`}
                        </div>
                        {r.flagged > 0 && <div className="text-xs text-red-700">{r.flagged} location flagged</div>}
                      </td>
                      <td className="text-right tabular-nums">
                        <div>{money(r.sales)}</div>
                        {r.sales > 0 && (
                          <div className={cn("text-xs", r.profit < 0 ? "text-red-700" : "text-muted-foreground")}>
                            {rs(r.profit)} profit · {m.toFixed(1)}%
                          </div>
                        )}
                        {r.returns > 0 && <div className="text-xs text-amber-700">{rs(r.returns)} returned</div>}
                      </td>
                      <td className="text-right font-medium tabular-nums">{money(r.collected)}</td>
                      <td>
                        <div className="flex items-baseline justify-between gap-2 tabular-nums">
                          <span>
                            {r.shopsOrdered} <span className="text-xs text-muted-foreground">of {r.shops}</span>
                          </span>
                          <span className="text-xs text-muted-foreground">{reach.toFixed(0)}%</span>
                        </div>
                        <div className="mt-1.5">
                          <Meter value={reach} tone={reach >= 60 ? "green" : reach >= 30 ? "amber" : "red"} />
                        </div>
                      </td>
                      <td className="text-right tabular-nums">
                        <div className={r.overdue > 0 ? "font-medium text-red-700" : "text-muted-foreground"}>{money(r.overdue)}</div>
                        <div className="text-xs text-muted-foreground">of {rs(r.outstanding)}</div>
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <div>{r.lastOrder ? fmtDay(r.lastOrder) : "Never"}</div>
                        {r.daysWorked > 0 && <div className="text-xs text-muted-foreground">{r.daysWorked} days active</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Orders booked per day">
        <div className="px-2 pt-3 pb-2">
          <Columns label="Order value booked by salespeople per day" data={t.orderTrend.map((x) => ({ key: x.key, values: [x.value] }))} series={[{ name: "Booked", color: SERIES_1 }]} height={180} />
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-5">
        {/* ───── Riders ───── */}
        <Panel title="Delivery riders" className="xl:col-span-3">
          {riders.length === 0 ? (
            <Empty text="No delivery riders yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-muted/40 text-xs text-muted-foreground">
                  <tr className="[&>th]:px-3 [&>th]:py-2.5 [&>th]:font-medium [&>th]:whitespace-nowrap">
                    <th className="text-left">Rider</th>
                    <th className="w-36 text-left">Delivered</th>
                    <th className="text-right">Goods value</th>
                    <th className="text-right">Avg time</th>
                    <th className="text-right">Cash taken</th>
                    <th className="text-right">Still with rider</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {riders.map((r) => {
                    const ok = r.delivered + r.partial;
                    const rate = pct(ok, r.assigned);
                    return (
                      <tr key={r.id} className="[&>td]:px-3 [&>td]:py-3 hover:bg-muted/30">
                        <td>
                          <div className="flex items-center gap-2.5">
                            <Initials name={r.name} className="from-amber-400 to-orange-600" />
                            <div className="min-w-0">
                              <div className="truncate font-medium">{r.name}</div>
                              <div className="text-xs text-muted-foreground">
                                {r.open > 0 ? `${r.open} on the road now` : `Last stop ${ago(r.lastStop)}`}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                            <span>
                              {ok} / {r.assigned}
                            </span>
                            {r.failed > 0 && <span className="text-red-700">{r.failed} failed</span>}
                          </div>
                          <div className="mt-1">
                            <Meter value={rate} tone={rate >= 90 ? "green" : rate >= 70 ? "amber" : "red"} />
                          </div>
                        </td>
                        <td className="text-right tabular-nums">{money(r.deliveredValue)}</td>
                        <td className="text-right tabular-nums">{mins(r.avgMinutes)}</td>
                        <td className="text-right tabular-nums">{money(r.collected)}</td>
                        <td className={cn("text-right tabular-nums", r.late ? "font-semibold text-red-700" : r.pending ? "text-amber-700" : "text-muted-foreground")}>
                          {money(r.pending)}
                          {r.late > 0 && <div className="text-[11px] font-normal">{r.late} late</div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        {/* ───── Office ───── */}
        <Panel title="Office staff" className="xl:col-span-2">
          {t.office.length === 0 ? (
            <Empty text="No office logins" />
          ) : (
            <ul className="divide-y">
              {t.office.map((o) => {
                const max = Math.max(...t.office.map((x) => x.actions), 1);
                return (
                  <li key={o.id} className="flex items-center gap-3 px-4 py-3">
                    <Initials name={o.name} className="from-sky-400 to-sky-700" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-medium">
                          {o.name}
                          {o.status === "disabled" && <Badge label="Sign-in off" tone="gray" />}
                        </span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums">{o.actions}</span>
                      </div>
                      <div className="mt-1">
                        <Meter value={(o.actions / max) * 100} />
                      </div>
                      <div className="mt-1 flex justify-between gap-2 text-xs text-muted-foreground">
                        <span>{o.documents} documents submitted</span>
                        <span>Seen {ago(o.lastAction ?? o.lastLogin)}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
