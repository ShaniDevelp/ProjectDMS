import { FileTextIcon, InfoIcon, PencilLineIcon, PlusIcon, SearchXIcon, SlidersHorizontalIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssignDelivery } from "@/components/AssignDelivery";
import { DocRowDelete } from "@/components/DocActions";
import { EmptyState, FilterField, NextActionLink, SearchInput } from "@/components/DmsListKit";
import { QuickViewButton } from "@/components/QuickView";
import { Badge, Card, CustomerLink, Money, PageHeader, Pager, paginate, Summary, TabLink, withParams } from "@/components/ui";
import { INVOICE_DELIVERY, type InvoiceDelivery } from "@/lib/delivery-meta";
import { DOC_EXTRA_LABEL, DOC_META, docHref, fmtMoney, isDocKind, type DocKind } from "@/lib/docs-meta";
import { requireAdmin } from "@/server/auth/dal";
import { deliveryMen } from "@/server/delivery";
import { formOptions, listDocs } from "@/server/queries";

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

/** The one most useful next document for a row, created pre-filled from it. */
function nextAction(kind: DocKind, r: Row): { kind: DocKind; label: string } | null {
  if (r.status !== "submitted") return null;
  const pending = r.totalQty !== null && r.doneQty !== null && r.doneQty < r.totalQty;
  switch (kind) {
    case "sales_order":
      return pending && !r.closed ? { kind: "sales_invoice", label: "Create Invoice" } : null;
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
      (!f.party || String(r.partyId) === f.party) &&
      (!f.rep || (f.rep === "none" ? r.repId === null : String(r.repId) === f.rep)) &&
      (!f.from || r.date >= f.from) &&
      (!f.to || r.date <= f.to),
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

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
  const isInvoices = kind === "sales_invoice";
  const admin = await requireAdmin();
  const [all, opts, men] = await Promise.all([listDocs(kind), formOptions(), isInvoices ? deliveryMen(admin.distributorId) : Promise.resolve([])]);
  const showMoney = all.some((r) => r.total !== null);
  const showOpen = all.some((r) => r.open !== null);
  const showDue = all.some((r) => r.dueDate !== null);
  const prog = PROGRESS[kind];
  const extraLabel = DOC_EXTRA_LABEL[kind];
  const hasRep = HAS_REP.includes(kind);
  const partyLabel = meta.party === "customer" ? "Customer" : meta.party === "supplier" ? "Supplier" : kind === "stock_transfer" ? "From → To" : "Place";

  // ───── what the party dropdown offers ─────
  const partyOptions =
    meta.party === "customer"
      ? opts.customers.map((c) => ({ value: String(c.id), label: c.name }))
      : meta.party === "supplier"
        ? opts.suppliers.map((x) => ({ value: String(x.id), label: x.name }))
        : kind === "stock_adjustment"
          ? opts.warehouses.map((w) => ({ value: String(w.id), label: `${w.name}${w.kind === "van" ? " (van)" : ""}` }))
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
  const from = isDate(one(sp.from)) ? one(sp.from) : "";
  const to = isDate(one(sp.to)) ? one(sp.to) : "";
  const sort = one(sp.sort) in SORTS ? one(sp.sort) : "new";
  const cur = { status, q, party, rep, delivery, from, to, sort: sort === "new" ? "" : sort };
  const href = (patch: Record<string, string | number | null>) => withParams(docHref(kind), cur, patch);

  const needle = q.toLowerCase();
  // Everything except the status tab: cards and tab counts use this, so they match what you filtered.
  const matched = all.filter(
    (r) =>
      (!needle || [r.no, r.party, r.extra ?? ""].some((v) => v.toLowerCase().includes(needle))) &&
      (!party || String(r.partyId) === party) &&
      (!rep || (rep === "none" ? r.repId === null : String(r.repId) === rep)) &&
      (!delivery || (r.status === "submitted" && r.delivery?.state === delivery)) &&
      (!from || r.date >= from) &&
      (!to || r.date <= to),
  );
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
  const filterCols = 1 + (partyOptions.length ? 1 : 0) + (hasRep ? 1 : 0) + (isInvoices ? 1 : 0) + 3; // search, party, rep, delivery, from, to, sort

  // Invoices: how many are in each delivery state (live invoices within the other filters).
  const deliveryCounts = new Map<InvoiceDelivery, number>();
  if (isInvoices) for (const r of matchedBeforeDelivery(all, { needle, party, rep, from, to })) if (r.status === "submitted" && r.delivery) deliveryCounts.set(r.delivery.state, (deliveryCounts.get(r.delivery.state) ?? 0) + 1);
  const notDelivered = deliveryCounts.get("not_delivered") ?? 0;

  return (
    <>
      <PageHeader
        title={meta.plural}
        subtitle={meta.blurb}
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
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Summary
            label={anyFilter ? "Matching documents" : `All ${meta.plural.toLowerCase()}`}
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
              hint={notDelivered ? "Assign them to a delivery man" : "All invoices are delivered"}
              tone={notDelivered ? "amber" : undefined}
              href={href({ delivery: delivery === "not_delivered" ? null : "not_delivered", status: null })}
              active={delivery === "not_delivered"}
            />
          )}
          {drafts > 0 && (
            <Summary
              label="Drafts (not submitted)"
              value={String(drafts)}
              hint="No effect until submitted"
              href={href({ status: status === "Draft" ? null : "Draft" })}
              active={status === "Draft"}
            />
          )}
        </div>
      )}

      <Card>
        {all.length > 0 && (
          <>
            {/* ───── Search + filters ───── */}
            <form
              method="get"
              action={docHref(kind)}
              className="grid gap-3 border-b bg-muted/30 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[minmax(200px,2fr)_repeat(var(--cols),minmax(130px,1fr))_auto]"
              style={{ "--cols": filterCols - 1 } as React.CSSProperties}
            >
              {status && <input type="hidden" name="status" value={status} />}
              <FilterField label="Search">
                <SearchInput name="q" defaultValue={q} placeholder={`No., ${partyLabel.toLowerCase()}${extraLabel ? `, ${extraLabel.toLowerCase()}` : ""}…`} />
              </FilterField>
              {partyOptions.length > 0 && (
                <FilterField label={partyLabel}>
                  <select name="party" defaultValue={party} className="input">
                    <option value="">All</option>
                    {partyOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </FilterField>
              )}
              {hasRep && (
                <FilterField label="Salesperson">
                  <select name="rep" defaultValue={rep} className="input">
                    <option value="">All</option>
                    {opts.salespersons.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    <option value="none">— None —</option>
                  </select>
                </FilterField>
              )}
              {isInvoices && (
                <FilterField label="Delivery status">
                  <select name="delivery" defaultValue={delivery} className="input">
                    <option value="">All</option>
                    {(Object.keys(INVOICE_DELIVERY) as InvoiceDelivery[]).map((k) => (
                      <option key={k} value={k}>
                        {INVOICE_DELIVERY[k].label} ({deliveryCounts.get(k) ?? 0})
                      </option>
                    ))}
                  </select>
                </FilterField>
              )}
              <FilterField label="From">
                <input type="date" name="from" defaultValue={from} className="input" />
              </FilterField>
              <FilterField label="To">
                <input type="date" name="to" defaultValue={to} className="input" />
              </FilterField>
              <FilterField label="Sort by">
                <select name="sort" defaultValue={sort} className="input">
                  {Object.entries(SORTS).map(([k, x]) => (
                    <option key={k} value={k}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </FilterField>
              <div className="flex items-end gap-2">
                <button className="btn" type="submit">
                  <SlidersHorizontalIcon /> Apply
                </button>
                {(anyFilter || status || sort !== "new") && (
                  <Link className="btn border-transparent bg-transparent shadow-none text-muted-foreground hover:text-foreground" href={docHref(kind)}>
                    <XIcon /> Clear
                  </Link>
                )}
              </div>
            </form>

            {/* Status tabs */}
            <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2.5">
              <span className="mr-1 text-xs font-medium text-muted-foreground">{isInvoices ? "Payment status:" : "Status:"}</span>
              <TabLink href={href({ status: null })} active={!status} label="All" count={matched.length} />
              {[...tabs].map(([label, t]) => (
                <TabLink key={label} href={href({ status: label })} active={status === label} label={label} count={t.count} />
              ))}
              <span className="ml-auto text-xs text-muted-foreground">
                {rows.length ? `Showing ${(pg.page - 1) * pg.size + 1}–${Math.min(pg.page * pg.size, rows.length)} of ${rows.length}` : "Nothing to show"}
              </span>
            </div>
          </>
        )}

        {all.length === 0 ? (
          <EmptyState icon={FileTextIcon} title={`No ${meta.plural.toLowerCase()} yet.`}>
            {FROM_SOURCE[kind] ? (
              FROM_SOURCE[kind]
            ) : (
              <Link href={`${docHref(kind)}/new`} className="btn-primary mt-2">
                <PlusIcon /> New {meta.title}
              </Link>
            )}
          </EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState icon={SearchXIcon} title="Nothing matches.">
            <Link className="btn mt-2" href={docHref(kind)}>
              <XIcon /> Clear filters
            </Link>
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>No.</th>
                  <th>Date</th>
                  <th>{partyLabel}</th>
                  {extraLabel && <th>{extraLabel}</th>}
                  {prog && <th>{prog.col}</th>}
                  {showMoney && <th className="num">Amount</th>}
                  {showOpen && <th className="num">Open</th>}
                  <th>{isInvoices ? "Payment status" : "Status"}</th>
                  {isInvoices && <th>Delivery</th>}
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pg.rows.map((r) => {
                  const action = nextAction(kind, r);
                  const pct = r.totalQty ? Math.min(100, Math.round(((r.doneQty ?? 0) / r.totalQty) * 100)) : 0;
                  return (
                    <tr key={r.id}>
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
                      {extraLabel && <td className="text-muted-foreground capitalize">{r.extra ?? ""}</td>}
                      {prog && (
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
                      <td>
                        <Badge {...r.badge} />
                      </td>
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
                          {isInvoices && r.status === "submitted" && r.delivery?.state === "not_delivered" ? (
                            <AssignDelivery invoiceId={r.id} no={r.no} customer={r.party} men={men} />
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
                    <td colSpan={3 + (extraLabel ? 1 : 0) + (prog ? 1 : 0)}>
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
                    <td colSpan={isInvoices ? 3 : 2}></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
        <Pager page={pg.page} pages={pg.pages} total={pg.total} size={pg.size} href={(p) => href({ page: p })} />
      </Card>
    </>
  );
}
