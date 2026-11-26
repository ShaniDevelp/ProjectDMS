import Link from "next/link";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  CalendarClockIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  InfoIcon,
  PackageIcon,
  PlusIcon,
  SearchXIcon,
  TruckIcon,
  WarehouseIcon,
  XIcon,
} from "lucide-react";
import { FilterField, KpiGrid, ReportEmpty, ReportFilters, ReportLink, ReportSection, ReportTable } from "@/components/ReportKit";
import { Badge, Money, PageHeader, Pager, paginate, Summary, TabLink } from "@/components/ui";
import { fmtMoney, fmtQty } from "@/lib/docs-meta";
import { stockReport } from "@/server/queries";

const n = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => String(v ?? "");

/** Batches expiring within this many days are flagged. */
const EXPIRY_WARN_DAYS = 60;

type Show = "low" | "short" | "expiring";
const SHOW_LABEL: Record<Show, string> = {
  low: "Low stock",
  short: "Promised more than in stock",
  expiring: `Expiring within ${EXPIRY_WARN_DAYS} days`,
};

type Status = { label: string; tone: "red" | "amber" | "green" | "gray"; tip: string; action?: { label: string; href: string } };

function href(p: { place?: string; show?: Show; q?: string; page?: number; bpage?: number }, hash = "") {
  const sp = new URLSearchParams();
  if (p.place) sp.set("place", p.place);
  if (p.show) sp.set("show", p.show);
  if (p.q) sp.set("q", p.q);
  if (p.page && p.page > 1) sp.set("page", String(p.page));
  if (p.bpage && p.bpage > 1) sp.set("bpage", String(p.bpage));
  const qs = sp.toString();
  return `/reports/stock${qs ? `?${qs}` : ""}${hash}`;
}

export default async function StockPage({ searchParams }: PageProps<"/reports/stock">) {
  const sp = await searchParams;
  const place = typeof sp.place === "string" && sp.place ? sp.place : undefined;
  const show = (["low", "short", "expiring"] as const).find((x) => x === sp.show);
  const q = typeof sp.q === "string" && sp.q.trim() ? sp.q.trim() : undefined;

  const { rows: raw, batches: rawBatches } = await stockReport();

  // Item totals across every place: "Low" means the business as a whole is running out (same rule as the Dashboard).
  const itemTotal = new Map<number, number>();
  for (const r of raw) itemTotal.set(n(r.id), (itemTotal.get(n(r.id)) ?? 0) + n(r.qty));

  const rows = raw.map((r) => {
    const ppc = n(r.pcs_per_carton);
    const qty = n(r.qty);
    const ordered = n(r.ordered_by_shops);
    const free = qty - ordered;
    const reorder = n(r.reorder_level);
    const isVan = r.place_kind === "van";
    const low = reorder > 0 && (isVan ? qty <= reorder : (itemTotal.get(n(r.id)) ?? 0) <= reorder);
    let status: Status;
    if (free < 0)
      status = {
        label: "Short",
        tone: "red",
        tip: `Shops ordered ${fmtQty(ordered, ppc)} but only ${fmtQty(qty, ppc)} is here.`,
        action: isVan ? { label: "Load van", href: "/docs/stock_transfer/new" } : { label: "Order more", href: "/docs/purchase_order/new" },
      };
    else if (low && isVan) status = { label: "Reload van", tone: "amber", tip: `Van has ${fmtQty(qty, ppc)}; reorder level is ${fmtQty(reorder, ppc)}.`, action: { label: "Load van", href: "/docs/stock_transfer/new" } };
    else if (low) status = { label: "Low", tone: "amber", tip: `Total stock is at or below the reorder level (${fmtQty(reorder, ppc)}).`, action: { label: "Order more", href: "/docs/purchase_order/new" } };
    else if (qty === 0) status = { label: "Empty", tone: "gray", tip: "Nothing here right now." };
    else status = { label: "OK", tone: "green", tip: "Enough stock." };
    return { r, ppc, qty, ordered, free, isVan, status };
  });

  const batches = rawBatches.map((b) => {
    const days = b.days_left === null ? null : n(b.days_left);
    return { b, days, warn: days !== null && days <= EXPIRY_WARN_DAYS };
  });

  // Places for the tabs (in name order), with row counts.
  const places = new Map<string, { name: string; van: boolean; count: number }>();
  for (const x of [...rows].sort((a, b) => s(a.r.warehouse).localeCompare(s(b.r.warehouse)))) {
    const id = s(x.r.warehouse_id);
    const p = places.get(id);
    if (p) p.count++;
    else places.set(id, { name: s(x.r.warehouse), van: x.isVan, count: 1 });
  }

  // Cards always reflect everything, so the numbers don't jump while filtering.
  const totalValue = rows.reduce((t, x) => t + n(x.r.value), 0);
  const itemsInStock = new Set(rows.filter((x) => x.qty > 0).map((x) => n(x.r.id))).size;
  const lowRows = rows.filter((x) => x.status.label === "Low" || x.status.label === "Reload van");
  const lowItems = new Set(lowRows.filter((x) => !x.isVan).map((x) => n(x.r.id))).size;
  const vansToReload = lowRows.filter((x) => x.isVan).length;
  const shortRows = rows.filter((x) => x.free < 0);
  const expiring = batches.filter((x) => x.warn);
  const expired = expiring.filter((x) => (x.days ?? 0) < 0);

  const needle = q?.toLowerCase();
  const matchText = (...vals: unknown[]) => !needle || vals.some((v) => s(v).toLowerCase().includes(needle));
  const shownRows = rows.filter(
    (x) =>
      (!place || s(x.r.warehouse_id) === place) &&
      (!show || show === "expiring" || (show === "low" ? lowRows.includes(x) : x.free < 0)) &&
      matchText(x.r.name, x.r.code),
  );
  const shownBatches = batches.filter((x) => (!place || s(x.b.warehouse_id) === place) && (show !== "expiring" || x.warn) && matchText(x.b.item, x.b.code, x.b.batch_no));
  const shownValue = shownRows.reduce((t, x) => t + n(x.r.value), 0);
  const rp = paginate(shownRows, sp.page);
  const bp = paginate(shownBatches, sp.bpage);
  const filtered = Boolean(place || show || q);

  return (
    <>
      <PageHeader
        title="Stock Balance"
        subtitle="What you have, where it is, what’s already promised to shops, and what’s about to expire."
        actions={
          <>
            <Link className="btn" href="/docs/stock_transfer/new">
              <ArrowLeftRightIcon /> Move stock (Godown ⇄ Van)
            </Link>
            <Link className="btn-primary" href="/docs/stock_adjustment/new">
              <PlusIcon /> Adjust stock
            </Link>
          </>
        }
      />

      {raw.length > 0 && (
        <ReportFilters
          action="/reports/stock"
          hidden={{ place, show }}
          resetHref={href({})}
          canReset={filtered}
          submitLabel="Search"
          summary={[place ? places.get(place)?.name : "", show ? SHOW_LABEL[show] : "", q ? `“${q}”` : ""].filter(Boolean).join(" · ") || undefined}
          top={
            <nav className="flex flex-wrap gap-1.5 border-b px-3 py-2.5" aria-label="Filter by place">
              <TabLink href={href({ show, q })} active={!place} label="All places" count={rows.length} />
              {[...places].map(([id, p]) => (
                <TabLink
                  key={id}
                  href={href({ place: id, show, q })}
                  active={place === id}
                  label={
                    <>
                      {p.van ? <TruckIcon className="size-3.5" aria-hidden /> : <WarehouseIcon className="size-3.5" aria-hidden />}
                      {p.name}
                    </>
                  }
                  count={p.count}
                />
              ))}
            </nav>
          }
        >
          <FilterField label="Search" size="lg">
            <input type="search" name="q" defaultValue={q} placeholder="Search item name or code…" className="input" />
          </FilterField>
        </ReportFilters>
      )}

      {raw.length > 0 && (
        <KpiGrid>
          <Summary label="Stock value" value={fmtMoney(totalValue)} hint={`${itemsInStock} item${itemsInStock === 1 ? "" : "s"} · at average cost`} href={href({})} active={!filtered} />
          <Summary
            label="Low stock"
            value={lowItems + vansToReload ? `${lowItems} item${lowItems === 1 ? "" : "s"}` : "None"}
            hint={vansToReload ? `+ ${vansToReload} van row${vansToReload === 1 ? "" : "s"} to reload` : "Time to reorder"}
            tone={lowItems + vansToReload ? "amber" : "green"}
            href={href({ show: "low" })}
            active={show === "low"}
          />
          <Summary
            label="Promised > in stock"
            value={shortRows.length ? `${shortRows.length} row${shortRows.length === 1 ? "" : "s"}` : "None"}
            hint="Shops ordered more than you have"
            tone={shortRows.length ? "red" : "green"}
            href={href({ show: "short" })}
            active={show === "short"}
          />
          <Summary
            label={`Expiring ≤ ${EXPIRY_WARN_DAYS} days`}
            value={expiring.length ? `${expiring.length} batch${expiring.length === 1 ? "" : "es"}` : "None"}
            hint={expired.length ? `${expired.length} already expired` : "Sell these first"}
            tone={expired.length ? "red" : expiring.length ? "amber" : "green"}
            href={href({ show: "expiring" }, "#batches")}
            active={show === "expiring"}
          />
        </KpiGrid>
      )}

      <details className="group no-print mb-4 rounded-xl border border-sky-100 bg-sky-50/60 px-4 py-2.5 text-sm text-foreground/80">
        <summary className="flex cursor-pointer select-none items-center gap-2 font-medium text-sky-800">
          <InfoIcon className="size-4" aria-hidden />
          How to read this page
          <ChevronDownIcon className="ml-auto size-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <b>In stock</b> = physically there now. <b>Promised to shops</b> = confirmed sales orders not invoiced yet.
          </li>
          <li>
            <b>Free to sell</b> = In stock − Promised. That’s what you can still sell to new shops.
          </li>
          <li>
            <b>Low</b> = total stock at or below the item’s reorder level → order more. <b>Reload van</b> = that van is running out → move stock from the godown.
          </li>
          <li>
            <b>Short</b> = promised more than you have → order or move stock before invoicing.
          </li>
          <li>Batches: oldest expiry is sold first automatically. Expired stock → Adjust stock with reason “Expiry”.</li>
          <li>Click an item name to see every in/out movement.</li>
        </ul>
      </details>

      <ReportSection
        title="Stock by place"
        icon={PackageIcon}
        description={raw.length > 0 ? `${shownRows.length} row${shownRows.length === 1 ? "" : "s"}` : undefined}
        toolbar={
          show && (
            <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              Showing only:
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 font-medium text-sky-800">
                {SHOW_LABEL[show]}
                <Link href={href({ place, q })} scroll={false} className="no-print -mr-1 ml-0.5 rounded-full p-0.5 text-sky-700 hover:bg-sky-200 hover:text-sky-900" aria-label="Clear filter">
                  <XIcon className="size-3" aria-hidden />
                </Link>
              </span>
            </div>
          )
        }
      >
        {raw.length === 0 ? (
          <ReportEmpty icon={PackageIcon} title="No stock yet.">
            Receive goods with a <ReportLink href="/docs/grn/new">Goods Receipt</ReportLink> or enter opening stock with{" "}
            <ReportLink href="/docs/stock_adjustment/new">Adjust stock → Opening</ReportLink>.
          </ReportEmpty>
        ) : (
          <>
            {show === "expiring" ? (
              <ReportEmpty icon={CalendarClockIcon} title="Expiring batches are listed below." />
            ) : shownRows.length === 0 ? (
              <ReportEmpty
                icon={show ? CircleCheckIcon : SearchXIcon}
                title={show === "low" ? "Nothing is running low." : show === "short" ? "Every order is covered by stock." : "Nothing matches."}
              >
                {filtered && <ReportLink href={href({})}>Show everything</ReportLink>}
              </ReportEmpty>
            ) : (
              <ReportTable>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Place</th>
                    <th className="num">In stock</th>
                    <th className="num">Promised to shops</th>
                    <th className="num">Free to sell</th>
                    <th className="num">Value</th>
                    <th>Status</th>
                    <th className="num no-print">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rp.rows.map(({ r, ppc, qty, ordered, free, isVan, status }) => (
                    <tr key={`${s(r.id)}-${s(r.warehouse_id)}`} className={free < 0 ? "bg-red-50/50 hover:bg-red-50" : ""}>
                      <td>
                        <Link className="font-medium text-sky-700 underline-offset-4 hover:underline" href={`/reports/ledger?item=${s(r.id)}`} title="See every in/out movement">
                          {s(r.name)}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {s(r.code)}
                          {ppc > 1 ? ` · ${ppc} pcs/ctn` : ""}
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        {s(r.warehouse)} {isVan && <Badge label="Van" tone="blue" />}
                      </td>
                      <td className="num whitespace-nowrap font-medium">{fmtQty(qty, ppc)}</td>
                      <td className="num whitespace-nowrap">{ordered ? <span className="text-amber-700">{fmtQty(ordered, ppc)}</span> : <span className="text-muted-foreground/50">—</span>}</td>
                      <td className={`num whitespace-nowrap font-semibold ${free < 0 ? "text-red-700" : free === 0 ? "text-muted-foreground" : "text-emerald-700"}`}>{fmtQty(free, ppc)}</td>
                      <td className="num whitespace-nowrap">
                        <Money v={n(r.value)} />
                        <div className="text-xs text-muted-foreground">
                          <Money v={n(r.valuation_rate)} /> / pc
                        </div>
                      </td>
                      <td>
                        <span title={status.tip}>
                          <Badge label={status.label} tone={status.tone} />
                        </span>
                        {status.tone !== "green" && status.tone !== "gray" && <div className="mt-0.5 max-w-48 text-xs text-muted-foreground">{status.tip}</div>}
                      </td>
                      <td className="num no-print whitespace-nowrap">
                        <span className="inline-flex items-center justify-end gap-2">
                          {status.action && (
                            <Link
                              href={status.action.href}
                              className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100"
                            >
                              {status.action.label} <ArrowRightIcon className="size-3.5" aria-hidden />
                            </Link>
                          )}
                          <Link
                            href={`/docs/stock_adjustment/new?wh=${s(r.warehouse_id)}&item=${s(r.id)}`}
                            className="text-xs text-muted-foreground underline-offset-4 hover:text-sky-700 hover:underline"
                            title="Fix the quantity after counting, or remove damaged goods"
                          >
                            Adjust
                          </Link>
                          <Link href={`/reports/ledger?item=${s(r.id)}`} className="text-xs text-muted-foreground underline-offset-4 hover:text-sky-700 hover:underline">
                            History
                          </Link>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={5}>{filtered ? `Total of ${shownRows.length} shown row${shownRows.length === 1 ? "" : "s"}` : "Total stock value"}</td>
                    <td className="num whitespace-nowrap">
                      <Money v={shownValue} />
                    </td>
                    <td></td>
                    <td className="no-print"></td>
                  </tr>
                </tfoot>
              </ReportTable>
            )}
            <Pager page={rp.page} pages={rp.pages} total={rp.total} size={rp.size} href={(pg) => href({ place, show, q, page: pg, bpage: bp.page })} />
          </>
        )}
      </ReportSection>

      <ReportSection id="batches" className="scroll-mt-4" title="Batches by expiry" icon={CalendarClockIcon} description="Soonest first · sales take from the top batch automatically">
        {rawBatches.length === 0 ? (
          <ReportEmpty icon={CalendarClockIcon} title="No batch-tracked stock.">
            Tick “Track batch &amp; expiry” on an item to see its batches here.
          </ReportEmpty>
        ) : shownBatches.length === 0 ? (
          show === "expiring" ? (
            <ReportEmpty icon={CircleCheckIcon} title="Nothing expires soon." />
          ) : (
            <ReportEmpty icon={SearchXIcon} title="No batches match." />
          )
        ) : (
          <ReportTable>
            <thead>
              <tr>
                <th>Item</th>
                <th>Place</th>
                <th>Batch</th>
                <th>Expiry date</th>
                <th className="num">Qty</th>
                <th>Status</th>
                <th className="num no-print">Actions</th>
              </tr>
            </thead>
            <tbody>
              {bp.rows.map(({ b, days }, i) => {
                const isExpired = days !== null && days < 0;
                const tone = days === null ? "gray" : isExpired ? "red" : days <= 30 ? "red" : days <= EXPIRY_WARN_DAYS ? "amber" : "green";
                const label = days === null ? "No expiry" : isExpired ? `Expired ${-days}d ago` : days === 0 ? "Expires today" : `${days}d left`;
                return (
                  <tr key={i} className={isExpired ? "bg-red-50/50 hover:bg-red-50" : ""}>
                    <td>
                      <span className="font-medium text-foreground">{s(b.item)}</span>
                      <div className="text-xs text-muted-foreground">{s(b.code)}</div>
                    </td>
                    <td className="whitespace-nowrap">
                      {s(b.warehouse)} {b.place_kind === "van" && <Badge label="Van" tone="blue" />}
                    </td>
                    <td className="font-mono text-xs">{s(b.batch_no)}</td>
                    <td className="whitespace-nowrap">{b.expiry_date ? fmtDate(s(b.expiry_date)) : "—"}</td>
                    <td className="num whitespace-nowrap">{fmtQty(n(b.qty), n(b.pcs_per_carton))}</td>
                    <td>
                      <Badge label={label} tone={tone} />
                    </td>
                    <td className="num no-print whitespace-nowrap">
                      {isExpired ? (
                        <Link
                          href={`/docs/stock_adjustment/new?reason=expiry&wh=${s(b.warehouse_id)}&item=${s(b.item_id)}&batch=${s(b.batch_id)}`}
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                        >
                          Write off <ArrowRightIcon className="size-3.5" aria-hidden />
                        </Link>
                      ) : days !== null && days <= EXPIRY_WARN_DAYS ? (
                        <span className="text-xs text-amber-700">Sell first</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ReportTable>
        )}
        <Pager page={bp.page} pages={bp.pages} total={bp.total} size={bp.size} href={(pg) => href({ place, show, q, page: rp.page, bpage: pg }, "#batches")} />
      </ReportSection>
    </>
  );
}

/** "2026-12-05" → "5 Dec 2026" */
function fmtDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}
