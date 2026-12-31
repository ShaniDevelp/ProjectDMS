import { AlertTriangleIcon, BoxesIcon, CalendarClockIcon, PackageXIcon, SnailIcon, StoreIcon } from "lucide-react";
import type { Metadata } from "next";
import { SERIES_1, SERIES_2 } from "@/components/owner/OwnerCharts";
import { BarList, Empty, Kpi, money, OwnerHeader, Panel, pct, Rank, rs, SplitBar } from "@/components/owner/OwnerKit";
import { fmtQty } from "@/lib/docs-meta";
import { fmtDay } from "@/lib/period";
import { cn } from "@/lib/utils";
import { requireOwner } from "@/server/auth/dal";
import { ownerProducts, resolveOwnerPeriod } from "@/server/owner";

export const metadata: Metadata = { title: "Products & shops · Bayyan" };

const REASON: Record<string, string> = { unsold: "Unsold", damaged: "Damaged", expired: "Expired", wrong_item: "Wrong item", other: "Other" };
const REASON_COLOR = [SERIES_1, SERIES_2, "#00b894", "#f2a600", "#ee7fac"];
const TYPE_COLOR = [SERIES_1, SERIES_2, "#00b894", "#f2a600", "#ee7fac", "#008a17"];

const TH = "[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium [&>th]:whitespace-nowrap";
const TD = "align-middle [&>td]:px-4 [&>td]:py-3 hover:bg-muted/30";

export default async function OwnerProductsPage({ searchParams }: PageProps<"/owner/products">) {
  await requireOwner();
  const p = resolveOwnerPeriod(await searchParams);
  const d = await ownerProducts(p);
  const itemsTotal = d.items.reduce((a, x) => a + x.sales, 0);
  const expiringValue = d.expiring.reduce((a, x) => a + x.value, 0);

  return (
    <div className="space-y-5">
      <OwnerHeader title="Products & shops" path="/owner/products" period={p} />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi hero label="Stock value" icon={BoxesIcon} value={money(d.stock.value)} sub={<span className="text-muted-foreground">{d.stock.inStock} items in stock</span>} />
        <Kpi
          label="Not sold in 60 days"
          icon={SnailIcon}
          tone="amber"
          value={money(d.stock.slowValue)}
          valueTone={d.stock.slowValue > 0 ? "amber" : undefined}
          sub={<span className="text-muted-foreground">{pct(d.stock.slowValue, d.stock.value).toFixed(0)}% of stock</span>}
        />
        <Kpi
          label="Expiring in 90 days"
          icon={CalendarClockIcon}
          tone="red"
          value={money(expiringValue)}
          valueTone={expiringValue > 0 ? "red" : undefined}
          sub={<span className="text-muted-foreground">{d.expiring.length} batches</span>}
        />
        <Kpi
          label="Out of stock"
          icon={d.stock.outOfStock ? PackageXIcon : AlertTriangleIcon}
          tone={d.stock.outOfStock ? "red" : "amber"}
          value={`${d.stock.outOfStock} ${d.stock.outOfStock === 1 ? "item" : "items"}`}
          valueTone={d.stock.outOfStock ? "red" : undefined}
          sub={<span className={d.stock.low ? "text-amber-700" : "text-muted-foreground"}>{d.stock.low} running low</span>}
        />
      </div>

      {/* ───── Best sellers ───── */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Best-selling products" className="xl:col-span-2">
          {d.items.length === 0 ? (
            <Empty text="No sales in this period" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <tr className={TH}>
                    <th className="text-left">Product</th>
                    <th className="text-right">Sold</th>
                    <th className="text-right">Sales</th>
                    <th className="w-36 text-left">Share</th>
                    <th className="text-right">Shops</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {d.items.map((x, i) => {
                    const share = pct(x.sales, itemsTotal);
                    const m = pct(x.profit, x.sales);
                    return (
                      <tr key={x.id} className={TD}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <Rank i={i} />
                            <div className="min-w-0">
                              <div className="max-w-64 truncate font-medium">{x.name}</div>
                              <div className="text-xs text-muted-foreground">{x.code}</div>
                            </div>
                          </div>
                        </td>
                        <td className="text-right whitespace-nowrap tabular-nums">{fmtQty(x.qty, x.ppc)}</td>
                        <td className="text-right tabular-nums">
                          <div className="font-semibold">{money(x.sales)}</div>
                          <div className={cn("text-xs", x.profit < 0 ? "text-red-700" : "text-muted-foreground")}>
                            {rs(x.profit)} profit · {m.toFixed(1)}%
                          </div>
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                              <div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
                            </div>
                            <span className="w-9 text-right text-xs text-muted-foreground tabular-nums">{share.toFixed(0)}%</span>
                          </div>
                        </td>
                        <td className="text-right tabular-nums">{x.shops}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Stock by supplier">
          <BarList empty="No stock" rows={d.bySupplier.map((s) => ({ key: s.id, label: s.name, value: s.value }))} />
        </Panel>
      </div>

      {/* ───── Stock risks ───── */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Slow stock · not sold in 60 days">
          {d.slow.length === 0 ? (
            <Empty text="Every item in stock sold recently" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <tr className={TH}>
                    <th className="text-left">Product</th>
                    <th className="text-right">In stock</th>
                    <th className="text-right">Value</th>
                    <th className="text-right">Last sold</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {d.slow.map((x) => (
                    <tr key={x.id} className={TD}>
                      <td>
                        <div className="max-w-56 truncate font-medium">{x.name}</div>
                        <div className="text-xs text-muted-foreground">{x.code}</div>
                      </td>
                      <td className="text-right whitespace-nowrap tabular-nums">{fmtQty(x.qty, x.ppc)}</td>
                      <td className="text-right font-medium tabular-nums text-amber-700">{money(x.value)}</td>
                      <td className="text-right text-xs whitespace-nowrap text-muted-foreground">{x.lastSold ? fmtDay(x.lastSold) : "Never"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Expiring soon">
          {d.expiring.length === 0 ? (
            <Empty text="No batches expire in the next 90 days" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <tr className={TH}>
                    <th className="text-left">Product</th>
                    <th className="text-right">Qty</th>
                    <th className="text-right">Value</th>
                    <th className="text-right">Expires</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {d.expiring.map((x) => (
                    <tr key={`${x.item}-${x.batch}`} className={TD}>
                      <td>
                        <div className="max-w-56 truncate font-medium">{x.item}</div>
                        <div className="text-xs text-muted-foreground">Batch {x.batch}</div>
                      </td>
                      <td className="text-right whitespace-nowrap tabular-nums">{fmtQty(x.qty, x.ppc)}</td>
                      <td className="text-right tabular-nums">{money(x.value)}</td>
                      <td className="text-right whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                            x.daysLeft <= 0 ? "bg-red-100 text-red-800" : x.daysLeft <= 30 ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800",
                          )}
                        >
                          {x.daysLeft <= 0 ? "Expired" : `${x.daysLeft} days`}
                        </span>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">{fmtDay(x.expiry)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {/* ───── Shops ───── */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Top shops" className="xl:col-span-2">
          {d.customers.length === 0 ? (
            <Empty text="No sales in this period" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-sm">
                <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <tr className={TH}>
                    <th className="text-left">Shop</th>
                    <th className="text-right">Bills</th>
                    <th className="text-right">Sales</th>
                    <th className="text-right">Owes now</th>
                    <th className="text-right">Last bill</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {d.customers.map((c, i) => (
                    <tr key={c.id} className={TD}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <Rank i={i} />
                          <div className="min-w-0">
                            <div className="max-w-56 truncate font-medium">{c.name}</div>
                            {c.type && <div className="text-xs text-muted-foreground">{c.type}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="text-right tabular-nums">{c.invoices}</td>
                      <td className="text-right tabular-nums">
                        <div className="font-semibold">{money(c.sales)}</div>
                        <div className={cn("text-xs", c.profit < 0 ? "text-red-700" : "text-muted-foreground")}>{rs(c.profit)} profit</div>
                      </td>
                      <td className={cn("text-right tabular-nums", c.owes > 0 ? "text-amber-700" : "text-muted-foreground")}>{money(c.owes)}</td>
                      <td className="text-right text-xs whitespace-nowrap text-muted-foreground">{c.lastBill ? fmtDay(c.lastBill) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Sales by shop type">
          <SplitBar parts={d.types.map((t, i) => ({ key: t.type, label: `${t.type} · ${t.shops}`, value: t.sales, color: TYPE_COLOR[i % TYPE_COLOR.length] }))} />
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Shops gone quiet · no bill in 30 days">
          {d.quiet.length === 0 ? (
            <Empty text="Every regular shop bought this month" />
          ) : (
            <ul className="divide-y">
              {d.quiet.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700" aria-hidden>
                    <StoreIcon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{c.name}</div>
                    <div className="text-xs text-muted-foreground">Last bill {c.lastBill ? fmtDay(c.lastBill) : "—"}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-medium tabular-nums">{rs(c.salesBefore)}</div>
                    {c.owes > 0 && <div className="text-[11px] text-amber-700 tabular-nums">owes {rs(c.owes)}</div>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Returns by reason">
          <SplitBar
            parts={d.returns.map((r, i) => ({ key: r.reason, label: `${REASON[r.reason] ?? r.reason} · ${r.count}`, value: r.value, color: REASON_COLOR[i % REASON_COLOR.length] }))}
          />
        </Panel>

        <Panel title="New shops · last 12 months">
          <div className="px-2 pt-3 pb-2">
            <NewShops data={d.newShops} />
          </div>
        </Panel>
      </div>
    </div>
  );
}

/** Count per month as simple columns with the number on top (counts, not money). */
function NewShops({ data }: { data: { key: string; n: number }[] }) {
  const max = Math.max(1, ...data.map((x) => x.n));
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return (
    <div className="flex h-48 items-end gap-1 px-2" role="img" aria-label="New shops added per month">
      {data.map((x) => (
        <div key={x.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className={cn("text-[10px] tabular-nums", x.n ? "text-foreground" : "text-muted-foreground/50")}>{x.n}</span>
          <div className="w-full max-w-6 rounded-t" style={{ height: `${(x.n / max) * 100}%`, minHeight: x.n ? 3 : 0, background: SERIES_1 }} />
          <span className="text-[10px] text-muted-foreground">{M[Number(x.key.slice(5)) - 1]}</span>
        </div>
      ))}
    </div>
  );
}

