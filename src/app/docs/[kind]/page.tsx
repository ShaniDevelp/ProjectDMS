import { FileTextIcon, InfoIcon, PencilLineIcon, PlusIcon, SearchXIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AssignDelivery } from "@/components/AssignDelivery";
import { DocRowDelete } from "@/components/DocActions";
import { PeriodFilterBar } from "@/components/PeriodFilterBar";
import { MultiSelect } from "@/components/MultiSelect";
import { EmptyState, NextActionLink, SearchInput } from "@/components/DmsListKit";
import { BulkBar, RowCheck, SelectAllCheck, SelectionProvider, type OrderRowInfo } from "@/components/OrderSelection";
import { PrintInvoicesButton } from "@/components/PrintInvoices";
import { ShortStock } from "@/components/ShortStock";
import { QuickViewButton } from "@/components/QuickView";
import { Badge, Card, CustomerLink, Money, PageHeader, Pager, paginate, Summary, TabLink, withParams } from "@/components/ui";
import { INVOICE_DELIVERY, RETURN_REASON_LABEL, RETURN_STOCK_LABEL, type InvoiceDelivery } from "@/lib/delivery-meta";
import { DOC_EXTRA_LABEL, DOC_META, docHref, fmtMoney, isDocKind, type DocKind } from "@/lib/docs-meta";
import { requireAdmin } from "@/server/auth/dal";
import { deliveryMen } from "@/server/delivery";
import { periodParams, periodPresets, periodText, resolvePeriod } from "@/lib/period";
import { today } from "@/server/util";
import { formOptions, listDocs, shortOrderLines } from "@/server/queries";

type Row = Awaited<ReturnType<typeof listDocs>>[number];

/** Documents that can only be made from a source document. */
const FROM_SOURCE: Partial<Record<DocKind, string>> = {
  purchase_bill: "Open a submitted Goods Receipt and click “Create Purchase Bill”.",
  sales_return: "Open a submitted Sales Invoice and click “Create Return”.",
};

/** Kinds tracked by line progress, with the wording for the pending summary. */
const PROGRESS: Partial<Record<DocKind, { verb: string; col: string }>> = {
  sales_order: { verb: "to deliver", col: "Delivered" },
  purchase_order: { verb: "to receive", col: "Received" },
  grn: { verb: "to bill", col: "Billed" },
};

/** Documents that carry a salesperson. */
const HAS_REP: DocKind[] = ["sales_order", "sales_invoice", "receipt"];

type InvRow = Awaited<ReturnType<typeof listDocs>>[number];

/** One payment status for an order, from its live invoices (null = nothing invoiced yet). */
function orderPayment(invs: InvRow[]): { badge: { label: string; tone: "gray" | "blue" | "amber" | "green" | "red" }; open: number; total: number } | null {
  const live = invs.filter((i) => i.status === "submitted");
  if (!live.length) return null;
  const open = live.reduce((t, i) => t + Math.max(0, i.open ?? 0), 0);
  const total = live.reduce((t, i) => t + (i.total ?? 0), 0);
  if (open <= 0) return { badge: { label: "Paid", tone: "green" }, open, total };
  if (live.some((i) => i.badge.label === "Overdue")) return { badge: { label: "Overdue", tone: "red" }, open, total };
  if (open < total) return { badge: { label: "Partly Paid", tone: "blue" }, open, total };
  return { badge: { label: "Payment Pending", tone: "amber" }, open, total };
}

/** The one most useful next document for a row, created pre-filled from it. */
function nextAction(kind: DocKind, r: Row): { kind: DocKind; label: string } | null {
  if (r.status !== "submitted") return null;
  const pending = r.totalQty !== null && r.doneQty !== null && r.doneQty < r.totalQty;
  switch (kind) {
    case "sales_order":
      // Invoicing is its own step: only offer it while some qty is not on an invoice yet.
      return r.totalQty !== null && r.invoicedQty !== null && r.invoicedQty < r.totalQty && !r.closed ? { kind: "sales_invoice", label: "Create Invoice" } : null;
    case "purchase_order":
      return pending && !r.closed ? { kind: "grn", label: "Receive (GRN)" } : null;
    case "grn":
      return pending ? { kind: "purchase_bill", label: "Create Bill" } : null;
    case "sales_invoice":
      // Money is taken on delivery; the office only chases it once the goods are delivered.
      return (r.open ?? 0) > 0 && (r.delivery?.state === "delivered" || r.delivery?.state === "partial") ? { kind: "receipt", label: "Receive Payment" } : null;
    case "purchase_bill":
      return (r.open ?? 0) > 0 ? { kind: "supplier_payment", label: "Pay" } : null;
    default:
      return null;
  }
}

/** Rows that pass every filter except the delivery one (so the dropdown counts match what you filtered). */
function matchedBeforeDelivery(all: Row[], f: { needle: string; party: string; rep: string; from: string; to: string }) {
  return all.filter(
    (r) =>
      (!f.needle || [r.no, r.party, r.extra ?? ""].some((v) => v.toLowerCase().includes(f.needle))) &&
      (!f.party || inCsv(f.party, String(r.partyId))) &&
      repMatches(f.rep, r.repId) &&
      (!f.from || r.date >= f.from) &&
      (!f.to || r.date <= f.to),
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
/** `csv` is a comma list from the URL; empty means "everything". */
const inCsv = (csv: string, v: string) => !csv || csv.split(",").includes(v);
const repMatches = (csv: string, repId: number | null) => !csv || csv.split(",").some((x) => (x === "none" ? repId === null : String(repId) === x));

/** "2026-12-05" → "5 Dec 2026" */
function fmtDate(x: string) {
  const [y, m, d] = x.split("-").map(Number);
  if (!y || !m || !d) return x;
  return `${d} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]} ${y}`;
}

export default async function DocListPage({ params, searchParams }: PageProps<"/docs/[kind]">) {
  const { kind } = await params;
  if (!isDocKind(kind)) notFound();
  const sp = await searchParams;

  const meta = DOC_META[kind];
  // One place for selling: invoices live inside their sales order.
  if (kind === "sales_invoice") redirect(`/docs/sales_order${one(sp.status) === "Draft" ? "?status=Draft" : ""}`);
  const isInvoices = false as boolean;
  const isOrders = kind === "sales_order";
  const admin = await requireAdmin();
  const [all, opts, men, invAll, shortAll] = await Promise.all([
    listDocs(kind),
    formOptions(),
    isOrders ? deliveryMen(admin.distributorId) : Promise.resolve([]),
    isOrders ? listDocs("sales_invoice") : Promise.resolve([] as InvRow[]),
    isOrders ? shortOrderLines() : Promise.resolve([]),
  ]);
  const invsBySo = new Map<number, InvRow[]>();
  for (const i of invAll) if (i.soId !== null) invsBySo.set(i.soId, [...(invsBySo.get(i.soId) ?? []), i]);
  const showMoney = all.some((r) => r.total !== null);
  const showOpen = all.some((r) => r.open !== null);
  const showDue = all.some((r) => r.dueDate !== null);
  const prog = PROGRESS[kind];
  const extraLabel = DOC_EXTRA_LABEL[kind];
  const isReturns = kind === "sales_return";
  const isReceipts = kind === "receipt";
  const hasRep = HAS_REP.includes(kind);
  const partyLabel = meta.party === "customer" ? "Customer" : meta.party === "supplier" ? "Supplier" : kind === "stock_transfer" ? "From → To" : "Place";

  // ───── what the party dropdown offers ─────
  const partyOptions =
    meta.party === "customer"
      ? opts.customers.map((c) => ({ value: String(c.id), label: c.name }))
      : meta.party === "supplier"
        ? opts.suppliers.map((x) => ({ value: String(x.id), label: x.name }))
        : kind === "stock_adjustment"
          ? opts.warehouses.map((w) => ({ value: String(w.id), label: w.name }))
          : [];

  // ───── sort options (only the ones that make sense for this kind) ─────
  const SORTS: Record<string, { label: string; cmp: (a: Row, b: Row) => number }> = {
    new: { label: "Newest first", cmp: (a, b) => b.date.localeCompare(a.date) || b.id - a.id },
    old: { label: "Oldest first", cmp: (a, b) => a.date.localeCompare(b.date) || a.id - b.id },
    ...(showMoney
      ? {
          high: { label: "Amount (highest)", cmp: (a: Row, b: Row) => (b.total ?? 0) - (a.total ?? 0) },
          low: { label: "Amount (lowest)", cmp: (a: Row, b: Row) => (a.total ?? 0) - (b.total ?? 0) },
        }
      : {}),
    ...(showOpen ? { open: { label: "Still to pay (highest)", cmp: (a: Row, b: Row) => (b.open ?? 0) - (a.open ?? 0) } } : {}),
    ...(showDue
      ? {
          due: {
            label: "Due date (soonest)",
            cmp: (a: Row, b: Row) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || b.id - a.id,
          },
        }
      : {}),
    ...(prog ? { pending: { label: `Most ${prog.verb}`, cmp: (a: Row, b: Row) => (b.pendingAmt ?? 0) - (a.pendingAmt ?? 0) } } : {}),
    party: { label: `${partyLabel} (A–Z)`, cmp: (a, b) => a.party.localeCompare(b.party) || b.id - a.id },
  };

  // ───── filters from the URL ─────
  const status = one(sp.status);
  const q = one(sp.q);
  const party = one(sp.party);
  const rep = hasRep ? one(sp.rep) : "";
  const delivery = isInvoices && one(sp.delivery) in INVOICE_DELIVERY ? one(sp.delivery) : "";
  /** Sales orders: only those whose location looks wrong. */
  const locFlagged = kind === "sales_order" && one(sp.loc) === "flagged";
  /** Sales orders: the items their stock can’t cover. */
  const shortView = isOrders && one(sp.short) === "1";
  // Opening the list shows today. A link that already filters (e.g. ?status=Draft or ?party=7) shows all time.
  const deepLink = Boolean(status || q || party || rep || delivery || locFlagged);
  const range = resolvePeriod(sp, today(), true, deepLink ? "all" : "today");
  const { from, to } = range;
  const sort = one(sp.sort) in SORTS ? one(sp.sort) : "new";
  const cur = { status, q, party, rep, delivery, loc: locFlagged ? "flagged" : "", short: shortView ? "1" : "", ...periodParams(range), sort: sort === "new" ? "" : sort };
  const href = (patch: Record<string, string | number | null>) => withParams(docHref(kind), cur, patch);

  const needle = q.toLowerCase();
  // Everything except the status tab: cards and tab counts use this, so they match what you filtered.
  const matched = all.filter(
    (r) =>
      (!needle || [r.no, r.party, r.extra ?? ""].some((v) => v.toLowerCase().includes(needle))) &&
      (!party || inCsv(party, String(r.partyId))) &&
      repMatches(rep, r.repId) &&
      (!delivery || (r.status === "submitted" && r.delivery?.state === delivery)) &&
      (!locFlagged || !!r.locFlag) &&
      (!from || r.date >= from) &&
      (!to || r.date <= to),
  );
  const matchedIds = new Set(matched.map((r) => r.id));
  const shortLines = shortAll.filter((l) => matchedIds.has(l.soId));
  const shortOrders = new Set(shortLines.map((l) => l.soId)).size;
  const rows = matched.filter((r) => !status || r.badge.label === status).sort(SORTS[sort].cmp);
  const pg = paginate(rows, sp.page);

  // Status tabs, in the order statuses first appear (newest first), with counts.
  const tabs = new Map<string, { tone: Row["badge"]["tone"]; count: number }>();
  for (const r of all) if (!tabs.has(r.badge.label)) tabs.set(r.badge.label, { tone: r.badge.tone, count: 0 });
  for (const r of matched) tabs.get(r.badge.label)!.count++;

  // ───── summary (live documents within the filters) ─────
  const live = matched.filter((r) => r.status === "submitted");
  const pendingDocs = prog ? live.filter((r) => !r.closed && (r.pendingAmt ?? 0) > 0) : [];
  const pendingValue = pendingDocs.reduce((s, r) => s + (r.pendingAmt ?? 0), 0);
  const openValue = showOpen ? live.reduce((s, r) => s + Math.max(0, r.open ?? 0), 0) : 0;
  const overdue = showOpen ? live.filter((r) => (r.open ?? 0) > 0 && r.badge.label === "Overdue") : [];
  const drafts = matched.filter((r) => r.status === "draft").length;
  const liveTotal = live.reduce((s, r) => s + (r.total ?? 0), 0);
  const anyFilter = Boolean(q || party || rep || delivery || from || to);
  const canReset = Boolean(q || party || rep || delivery || status || sort !== "new" || range.period !== "today");

  // Invoices: how many are in each delivery state (live invoices within the other filters).
  const deliveryCounts = new Map<InvoiceDelivery, number>();
  if (isInvoices) for (const r of matchedBeforeDelivery(all, { needle, party, rep, from, to })) if (r.status === "submitted" && r.delivery) deliveryCounts.set(r.delivery.state, (deliveryCounts.get(r.delivery.state) ?? 0) + 1);
  const notDelivered = deliveryCounts.get("not_delivered") ?? 0;

  // What each order row can do, for the bulk bar (orders only).
  const selectionInfo: OrderRowInfo[] = isOrders
    ? rows.map((r) => {
        const live = (invsBySo.get(r.id) ?? []).filter((i) => i.status === "submitted");
        return {
          id: r.id,
          no: r.no,
          customer: r.party,
          invoiceIds: live.map((i) => i.id),
          handOutIds: live.filter((i) => i.delivery?.state === "not_delivered").map((i) => i.id),
          billable: r.status === "submitted" && !r.closed && r.totalQty !== null && r.invoicedQty !== null && r.invoicedQty < r.totalQty,
        };
      })
    : [];

  return (
    <>
      <PageHeader
        title={meta.plural}
        actions={
          FROM_SOURCE[kind] ? null : (
            <Link href={`${docHref(kind)}/new`} className="btn-primary">
              <PlusIcon /> New {meta.title}
            </Link>
          )
        }
      />
      {FROM_SOURCE[kind] && (
        <p className="mb-4 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-sm text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
          <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {FROM_SOURCE[kind]}
        </p>
      )}

      {all.length > 0 && (
        <PeriodFilterBar action={docHref(kind)} presets={periodPresets(today(), true)} value={range} hidden={{ status }} resetHref={canReset ? docHref(kind) : null}>
          <SearchInput
            name="q"
            defaultValue={q}
            aria-label="Search"
            placeholder={`Search no., ${partyLabel.toLowerCase()}${extraLabel ? `, ${extraLabel.toLowerCase()}` : ""}…`}
          />
          {partyOptions.length > 0 && (
            <MultiSelect key={`p-${party}`} name="party" options={partyOptions} defaultValue={party ? party.split(",") : []} allLabel={`All ${partyLabel.toLowerCase()}s`} />
          )}
          {hasRep && (
            <MultiSelect
              key={`r-${rep}`}
              name="rep"
              options={[...opts.salespersons.map((p) => ({ value: String(p.id), label: p.name })), { value: "none", label: "— None —" }]}
              defaultValue={rep ? rep.split(",") : []}
              allLabel="All salespeople"
            />
          )}
          {isInvoices && (
            <select key={`d-${delivery}`} name="delivery" defaultValue={delivery} className="input" aria-label="Delivery status">
              <option value="">All deliveries</option>
              {(Object.keys(INVOICE_DELIVERY) as InvoiceDelivery[]).map((k) => (
                <option key={k} value={k}>
                  {INVOICE_DELIVERY[k].label} ({deliveryCounts.get(k) ?? 0})
                </option>
              ))}
            </select>
          )}
          <select key={`s-${sort}`} name="sort" defaultValue={sort} className="input" aria-label="Sort by">
            {Object.entries(SORTS).map(([k, x]) => (
              <option key={k} value={k}>
                {x.label}
              </option>
            ))}
          </select>
        </PeriodFilterBar>
      )}

      {all.length > 0 && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Summary
            label={anyFilter ? `${meta.plural} · ${periodText(range)}` : `All ${meta.plural.toLowerCase()}`}
            value={String(matched.length)}
            hint={showMoney ? `${fmtMoney(liveTotal)} confirmed` : anyFilter ? `of ${all.length} in total` : undefined}
            href={href({ status: null })}
            active={!status}
          />
          {prog && (
            <Summary
              label={`Pending ${prog.verb}`}
              value={fmtMoney(pendingValue)}
              hint={`${pendingDocs.length} document${pendingDocs.length === 1 ? "" : "s"}`}
              tone={pendingDocs.length ? "amber" : undefined}
              href={href({ sort: "pending", status: null })}
            />
          )}
          {showOpen && (
            <Summary
              label="Still to be paid"
              value={fmtMoney(openValue)}
              tone={openValue > 0 ? "amber" : undefined}
              href={href({ sort: "open", status: null })}
            />
          )}
          {showOpen && (
            <Summary
              label="Overdue"
              value={fmtMoney(overdue.reduce((s, r) => s + (r.open ?? 0), 0))}
              hint={`${overdue.length} document${overdue.length === 1 ? "" : "s"}`}
              tone={overdue.length ? "red" : undefined}
              href={tabs.has("Overdue") ? href({ status: status === "Overdue" ? null : "Overdue" }) : undefined}
              active={status === "Overdue"}
            />
          )}
          {isInvoices && (
            <Summary
              label="Not delivered yet"
              value={String(notDelivered)}
              tone={notDelivered ? "amber" : undefined}
              href={href({ delivery: delivery === "not_delivered" ? null : "not_delivered", status: null })}
              active={delivery === "not_delivered"}
            />
          )}
          {drafts > 0 && (
            <Summary
              label="Drafts (not submitted)"
              value={String(drafts)}
              href={href({ status: status === "Draft" ? null : "Draft" })}
              active={status === "Draft"}
            />
          )}
        </div>
      )}

      <SelectionProvider info={selectionInfo} men={men}>
      <Card>
        {all.length > 0 && (
          <>
            {/* Status tabs */}
            <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2.5">
              <span className="mr-1 text-xs font-medium text-muted-foreground">{isInvoices ? "Payment status:" : "Status:"}</span>
              <TabLink href={href({ status: null, short: null })} active={!status && !shortView} label="All" count={matched.length} />
              {[...tabs].map(([label, t]) => (
                <TabLink key={label} href={href({ status: label, short: null })} active={!shortView && status === label} label={label} count={t.count} />
              ))}
              {kind === "sales_order" && (locFlagged || all.some((r) => r.locFlag)) && (
                <TabLink href={href({ loc: locFlagged ? null : "flagged", page: null })} active={locFlagged} label="⚠ Location flagged" count={all.filter((r) => r.locFlag).length} />
              )}
              {isOrders && (shortView || shortOrders > 0) && (
                <TabLink href={href({ short: shortView ? null : "1", status: null, page: null })} active={shortView} label="Out of stock items" count={shortOrders} />
              )}
              <span className="ml-auto text-xs text-muted-foreground">
                {shortView ? `${shortLines.length} line${shortLines.length === 1 ? "" : "s"}` : rows.length ? `Showing ${(pg.page - 1) * pg.size + 1}–${Math.min(pg.page * pg.size, rows.length)} of ${rows.length}` : "Nothing to show"}
              </span>
            </div>
          </>
        )}

        {all.length === 0 ? (
          <EmptyState icon={FileTextIcon} title={`No ${meta.plural.toLowerCase()} yet.`}>
            {FROM_SOURCE[kind] ? null : (
              <Link href={`${docHref(kind)}/new`} className="btn-primary mt-2">
                <PlusIcon /> New {meta.title}
              </Link>
            )}
          </EmptyState>
        ) : shortView ? (
          shortLines.length ? (
            <ShortStock key={shortLines.map((l) => l.lineId).join(",")} lines={shortLines} />
          ) : (
            <EmptyState icon={SearchXIcon} title="Nothing to show" />
          )
        ) : rows.length === 0 ? (
          <EmptyState icon={SearchXIcon} title={matched.length || range.period === "all" ? "Nothing matches." : `No ${meta.plural.toLowerCase()} · ${periodText(range)}.`}>
            {range.period !== "all" ? (
              <Link className="btn mt-2" href={href({ period: "all", from: null, to: null, page: null })}>
                See all time
              </Link>
            ) : (
              <Link className="btn mt-2" href={docHref(kind)}>
                <XIcon /> Clear filters
              </Link>
            )}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl tbl-sticky-end">
              <thead>
                <tr>
                  {isOrders && (
                    <th className="w-8">
                      <SelectAllCheck ids={pg.rows.map((r) => r.id)} />
                    </th>
                  )}
                  <th>No.</th>
                  <th>Date</th>
                  <th>{partyLabel}</th>
                  {extraLabel && <th>{isOrders ? "Salesman" : extraLabel}</th>}
                  {isReceipts && (
                    <>
                      <th>Against invoice</th>
                      <th>Collected by</th>
                    </>
                  )}
                  {isReturns && (
                    <>
                      <th>Goods returned</th>
                      <th>Reason</th>
                    </>
                  )}
                  {prog && !isOrders && <th>{prog.col}</th>}
                  {showMoney && <th className="num">Amount</th>}
                  {showOpen && <th className="num">Open</th>}
                  <th>{isOrders ? "Delivery" : isInvoices ? "Payment status" : "Status"}</th>
                  {isOrders && <th>Payment</th>}
                  {isInvoices && <th>Delivery</th>}
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pg.rows.map((r) => {
                  const action = nextAction(kind, r);
                  const invs = isOrders ? (invsBySo.get(r.id) ?? []) : [];
                  const liveInvs = invs.filter((i) => i.status === "submitted");
                  const pay = orderPayment(invs);
                  const toHandOut = liveInvs.find((i) => i.delivery?.state === "not_delivered");
                  const toCollect = liveInvs.find((i) => (i.open ?? 0) > 0 && (i.delivery?.state === "delivered" || i.delivery?.state === "partial"));
                  const pct = r.totalQty ? Math.min(100, Math.round(((r.doneQty ?? 0) / r.totalQty) * 100)) : 0;
                  return (
                    <tr key={r.id}>
                      {isOrders && (
                        <td className="w-8 align-middle">
                          <RowCheck id={r.id} label={r.no} />
                        </td>
                      )}
                      <td className="whitespace-nowrap">
                        <Link href={docHref(kind, r.id)} className="font-medium text-sky-700 underline-offset-4 hover:underline dark:text-sky-400">
                          {r.no}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap text-muted-foreground">
                        {fmtDate(r.date)}
                        {r.dueDate && r.status === "submitted" && (r.open ?? 0) > 0 && (
                          <div className={`text-xs ${r.badge.label === "Overdue" ? "text-red-600" : "text-muted-foreground/70"}`}>due {fmtDate(r.dueDate)}</div>
                        )}
                      </td>
                      <td className="font-medium text-foreground">
                        {meta.party === "customer" ? (
                          <CustomerLink id={r.partyId} name={r.party} />
                        ) : partyOptions.length && r.partyId !== null ? (
                          <Link className="hover:text-sky-700 hover:underline" href={href({ party: r.partyId })} title={`Only ${r.party}`}>
                            {r.party}
                          </Link>
                        ) : (
                          r.party
                        )}
                      </td>
                      {extraLabel && (
                        <td className="text-muted-foreground capitalize">
                          {r.extra ?? ""}
                          {r.locFlag ? (
                            <div className="text-xs font-medium normal-case text-red-700" title={r.locFlag}>⚠ Location flagged</div>
                          ) : r.locType === "manual" ? (
                            <div className="text-xs normal-case">Manual location</div>
                          ) : null}
                          {isReceipts && r.receiptRef && <div className="text-xs normal-case">Ref: {r.receiptRef}</div>}
                        </td>
                      )}
                      {isReceipts && (
                        <>
                          <td className="min-w-40">
                            {r.against.length ? (
                              r.against.map((a) => (
                                <div key={a.id} className="whitespace-nowrap">
                                  <Link className="text-sky-700 underline-offset-2 hover:underline" href={docHref("sales_invoice", a.id)}>
                                    {a.no}
                                  </Link>{" "}
                                  <span className="text-xs text-muted-foreground">{fmtMoney(a.amount)}</span>
                                </div>
                              ))
                            ) : (
                              <span className="text-xs text-amber-700">Not applied to an invoice (advance)</span>
                            )}
                            {r.against.length > 0 && r.total !== null && r.against.reduce((t, a) => t + a.amount, 0) < r.total - 0.005 && (
                              <div className="text-xs text-amber-700">{fmtMoney(r.total - r.against.reduce((t, a) => t + a.amount, 0))} kept as advance</div>
                            )}
                          </td>
                          <td className="whitespace-nowrap">{r.receiptBy ?? <span className="text-muted-foreground/50">Not recorded</span>}</td>
                        </>
                      )}
                      {isReturns && (
                        <>
                          <td className="min-w-48">
                            <div className="text-foreground">{r.returnItems ?? "—"}</div>
                            {r.returnStock && <Badge {...RETURN_STOCK_LABEL[r.returnStock as keyof typeof RETURN_STOCK_LABEL]} />}
                          </td>
                          <td className="text-muted-foreground">{r.returnReason ? (RETURN_REASON_LABEL[r.returnReason] ?? r.returnReason) : "—"}</td>
                        </>
                      )}
                      {prog && !isOrders && (
                        <td className="min-w-32">
                          {r.status === "cancelled" ? (
                            <span className="text-muted-foreground/40">—</span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                                <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-sky-500"}`} style={{ width: `${pct}%` }} />
                              </div>
                              <span className="text-xs tabular-nums text-muted-foreground">{pct}%</span>
                            </div>
                          )}
                          {r.status === "submitted" && !r.closed && (r.pendingAmt ?? 0) > 0 && pct > 0 && (
                            <div className="mt-0.5 text-xs text-amber-700">{fmtMoney(r.pendingAmt)} left</div>
                          )}
                        </td>
                      )}
                      {showMoney && <td className="num whitespace-nowrap font-medium">{r.total === null ? "" : <Money v={r.total} />}</td>}
                      {showOpen && (
                        <td className={`num whitespace-nowrap ${r.badge.label === "Overdue" ? "text-red-700" : ""}`}>
                          {r.open ? <Money v={r.open} /> : <span className="text-muted-foreground/40">—</span>}
                        </td>
                      )}
                      <td className={isOrders ? "min-w-56" : undefined}>
                        <Badge {...r.badge} />
                        {isOrders && r.status === "submitted" && (r.totalQty ?? 0) > 0 && (
                          <div className="mt-1 text-xs text-muted-foreground">
                            {r.doneQty ?? 0} of {r.totalQty} pcs delivered
                          </div>
                        )}
                        {isOrders &&
                          liveInvs.map((i) => (
                            <div key={i.id} className="mt-1 text-xs text-muted-foreground">
                              <Link className="font-medium text-sky-700 underline-offset-2 hover:underline" href={docHref("sales_invoice", i.id)}>
                                {i.no}
                              </Link>
                              {i.delivery?.man ? ` · with ${i.delivery.man}` : ""}
                              {i.toReceive > 0 && <span className="text-sky-700"> · {i.collectedBy ?? "Delivery man"} collected {fmtMoney(i.toReceive)}</span>}
                            </div>
                          ))}
                        {r.returns.length > 0 && (
                          <div className="mt-1 text-xs text-amber-700">
                            Returned {fmtMoney(r.returns.reduce((t, x) => t + x.total, 0))}:{" "}
                            {r.returns.map((x, i) => (
                              <span key={x.id}>
                                {i > 0 && ", "}
                                <Link className="underline-offset-2 hover:underline" href={docHref("sales_return", x.id)}>
                                  {x.no}
                                </Link>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      {isOrders && (
                        <td className="whitespace-nowrap">
                          {pay ? <Badge {...pay.badge} /> : <span className="text-muted-foreground/40">{r.status === "submitted" ? "Not invoiced" : "—"}</span>}
                          {pay && pay.open > 0 && <div className="mt-1 text-xs text-muted-foreground">{fmtMoney(pay.open)} to pay</div>}
                        </td>
                      )}
                      {isInvoices && (
                        <td className="whitespace-nowrap">
                          {r.status === "submitted" && r.delivery ? (
                            <>
                              <Badge {...INVOICE_DELIVERY[r.delivery.state]} />
                              {r.delivery.man && <div className="mt-0.5 text-xs text-muted-foreground">with {r.delivery.man}</div>}
                              {r.toReceive > 0 && (
                                <div className="mt-1">
                                  <Badge label={`${r.collectedBy ?? "Delivery man"} collected ${fmtMoney(r.toReceive)}`} tone="blue" />
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-muted-foreground/40">—</span>
                          )}
                        </td>
                      )}
                      <td className="num whitespace-nowrap">
                        <span className="inline-flex items-center justify-end gap-2">
                          <QuickViewButton kind={kind} id={r.id} files={r.files} />
                          {isOrders && liveInvs.length > 0 && (
                            <PrintInvoicesButton
                              ids={liveInvs.map((i) => i.id)}
                              title={liveInvs.length === 1 ? `Print ${liveInvs[0].no}` : `Print ${liveInvs.length} invoices`}
                              className="h-7 px-2 text-xs"
                            />
                          )}
                          {isOrders && r.status === "submitted" && (toHandOut || toCollect) ? (
                            <span className="inline-flex flex-col items-end gap-1">
                              {action && <NextActionLink href={`${docHref(action.kind)}/new?from=${r.id}`}>{action.label}</NextActionLink>}
                              {toHandOut ? (
                                <AssignDelivery invoiceId={toHandOut.id} no={toHandOut.no} customer={r.party} men={men} />
                              ) : toCollect ? (
                                <NextActionLink href={`${docHref("receipt")}/new?from=${toCollect.id}`}>Receive Payment</NextActionLink>
                              ) : null}
                            </span>
                          ) : action ? (
                            <NextActionLink href={`${docHref(action.kind)}/new?from=${r.id}`}>{action.label}</NextActionLink>
                          ) : r.status === "draft" ? (
                            <Link
                              href={docHref(kind, r.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                            >
                              <PencilLineIcon className="size-3.5" aria-hidden /> Review &amp; submit
                            </Link>
                          ) : null}
                          <DocRowDelete kind={kind} id={r.id} no={r.no} status={r.status} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {showMoney && (
                <tfoot>
                  <tr className="font-semibold">
                    <td colSpan={3 + (isOrders ? 1 : 0) + (extraLabel ? 1 : 0) + (isReturns || isReceipts ? 2 : 0) + (prog && !isOrders ? 1 : 0)}>
                      Total of {rows.length} document{rows.length === 1 ? "" : "s"}
                      <span className="ml-1 text-xs font-normal text-muted-foreground">(cancelled not counted)</span>
                    </td>
                    <td className="num whitespace-nowrap">
                      <Money v={rows.filter((r) => r.status !== "cancelled").reduce((s, r) => s + (r.total ?? 0), 0)} />
                    </td>
                    {showOpen && (
                      <td className="num whitespace-nowrap">
                        <Money v={rows.filter((r) => r.status === "submitted").reduce((s, r) => s + Math.max(0, r.open ?? 0), 0)} />
                      </td>
                    )}
                    <td colSpan={isOrders ? 2 : 1}></td>
                    <td></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
        {!shortView && <Pager page={pg.page} pages={pg.pages} total={pg.total} size={pg.size} href={(p) => href({ page: p })} />}
      </Card>
      {isOrders && <BulkBar />}
      </SelectionProvider>
    </>
  );
}
