import { ArrowLeftIcon, ArrowRightIcon, BanknoteIcon, BookOpenIcon, GiftIcon, HandCoinsIcon, Link2Icon, PaperclipIcon, ReceiptTextIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CardHeading } from "@/components/DmsListKit";
import { AssignDelivery } from "@/components/AssignDelivery";
import { DocAttachments } from "@/components/Attachments";
import { requireAdmin } from "@/server/auth/dal";
import { deliveryMen } from "@/server/delivery";
import { DocActions, type NextStep } from "@/components/DocActions";
import { Badge, Card, CustomerLink, Field, Money, PageHeader } from "@/components/ui";
import { INVOICE_DELIVERY } from "@/lib/delivery-meta";
import { QtyBreakdown, freeTotalsText } from "@/components/QtyBreakdown";
import { DOC_META, docHref, fmtMoney, fmtQty, rateLabel, type DocKind } from "@/lib/docs-meta";
import { listAttachments } from "@/server/attachments";
import { calcLine, fmtValue, isFieldDocKind, resolveColumns, type ChargeSnap, type CustomValues } from "@/lib/doc-fields";
import { docSetup } from "@/server/doc-fields";
import { InvoiceLayoutButton } from "@/components/InvoiceLayoutButton";
import { InvoicePrint, type InvoicePrintData } from "@/components/InvoicePrint";
import { GrnPrint } from "@/components/GrnPrint";
import { getDoc, grnPrintData, invoicePrintData, listDocs } from "@/server/queries";
import { OrderLocationView } from "@/components/OrderLocationView";
import { getBusiness } from "@/server/business";

const n = (v: unknown) => Number(v ?? 0);

function nextSteps(kind: DocKind, head: Record<string, unknown>, lines: Record<string, unknown>[]): NextStep[] {
  const open = n(head.open);
  switch (kind) {
    case "purchase_order":
      return !head.closed && lines.some((l) => n(l.received_qty) < n(l.qty)) ? [{ kind: "grn", label: "Receive goods (GRN)" }] : [];
    case "grn":
      return lines.some((l) => n(l.billed_qty) < n(l.qty)) ? [{ kind: "purchase_bill", label: "Create Purchase Bill" }] : [];
    case "purchase_bill":
      return open > 0 ? [{ kind: "supplier_payment", label: "Pay supplier" }] : [];
    case "sales_order":
      return !head.closed && lines.some((l) => n(l.invoiced_qty) < n(l.qty)) ? [{ kind: "sales_invoice", label: "Create Invoice" }] : [];
    case "sales_invoice": {
      const steps: NextStep[] = [];
      // Payment is taken by the delivery man on delivery; the office only receives it once delivered.
      if (open > 0 && head.delivered) steps.push({ kind: "receipt", label: "Receive payment" });
      if (lines.some((l) => n(l.returned_qty) < n(l.qty))) steps.push({ kind: "sales_return", label: "Create Return" });
      return steps;
    }
    default:
      return [];
  }
}

export default async function DocViewPage({ params }: PageProps<"/docs/[kind]/[id]">) {
  const { kind, id } = await params;
  if (!(kind in DOC_META)) notFound();
  const k = kind as DocKind;
  const admin = await requireAdmin();
  const [doc, files, men] = await Promise.all([
    getDoc(k, Number(id)),
    listAttachments(k, Number(id)),
    k === "sales_invoice" || k === "sales_order" ? deliveryMen(admin.distributorId) : Promise.resolve([]),
  ]);
  if (!doc) notFound();
  const { head, lines, allocations } = doc;
  // On an order the invoices get their own card; the timeline keeps everything else.
  const related = k === "sales_order" ? doc.related.filter((r) => r.kind !== "sales_invoice") : doc.related;
  const orderInvoices = k === "sales_order" ? (await listDocs("sales_invoice")).filter((i) => i.soId === head.id && i.status === "submitted") : [];
  const meta = DOC_META[k];
  const isPay = k === "receipt" || k === "supplier_payment";
  const advance = isPay ? Math.max(0, n(head.total) - allocations.reduce((sum, a) => sum + n(a.amount), 0)) : 0;
  const hasMoneyLines = lines.some((l) => l.amount !== undefined);

  const progressCol: Partial<Record<DocKind, [string, string]>> = {
    purchase_order: ["received_qty", "Received"],
    grn: ["billed_qty", "Billed"],
    sales_order: ["invoiced_qty", "Invoiced"],
    sales_invoice: ["returned_qty", "Returned"],
  };
  const prog = progressCol[k];
  const pendingLabel: Partial<Record<DocKind, string>> = { purchase_order: "To receive", grn: "To bill", sales_order: "To deliver" };
  const pendLabel = pendingLabel[k];
  const showPending = Boolean(pendLabel) && head.status !== "cancelled" && !head.closed;
  /** Sales order / invoice: bonus, T.P, discount and taxes per line. */
  const isSale = k === "sales_order" || k === "sales_invoice";
  const hasBatchCol = k === "grn" || k === "purchase_order" || k === "purchase_bill" || k === "sales_order" || k === "sales_invoice" || k === "stock_transfer" || k === "stock_adjustment";
  const totalAmount = lines.reduce((s, l) => s + n(l.amount), 0);
  // Custom columns: the ones on the screen layout, plus any (e.g. archived) that this document has values for.
  const setup = await docSetup(k);
  const headValues = (head.custom ?? {}) as CustomValues;
  const headCharges = (head.charges ?? []) as ChargeSnap[];
  const lineHas = (id: number) => lines.some((l) => String(id) in ((l.custom ?? {}) as CustomValues) || ((l.charges ?? []) as ChargeSnap[]).some((c) => c.id === id));
  const shownIds = new Set(isFieldDocKind(k) ? resolveColumns(k, "screen", setup.layout, setup.fields).filter((c) => c.show && c.field).map((c) => c.field!.id) : []);
  const customCols = setup.fields.filter((f) => f.scope === "line" && (shownIds.has(f.id) || lineHas(f.id)) && (f.active || lineHas(f.id)));
  const headFields = setup.fields.filter((f) => f.scope === "header" && (String(f.id) in headValues || headCharges.some((c) => c.id === f.id)));
  // Supplier scheme: free pieces on PO / GRN lines.
  const hasFreeCol = (k === "purchase_order" || k === "grn") && lines.some((l) => n(l.free_qty) > 0);
  const totalFree = lines.reduce((s, l) => s + n(l.free_qty), 0);

  // The paper copy of an invoice (shown only when printing; the rest of the page is hidden then).
  let print: InvoicePrintData | null = null;
  const business = k === "sales_invoice" ? await getBusiness(admin.distributorId) : null;
  if (business) print = await invoicePrintData(doc, business);
  // The paper Purchase Receipt (goods receipt).
  const grnPrint = k === "grn" ? await grnPrintData(doc, await getBusiness(admin.distributorId)) : null;

  return (
    <>
      {print && <InvoicePrint d={print} />}
      {grnPrint && <GrnPrint d={grnPrint} />}
      <div className={print || grnPrint ? "print:hidden" : undefined}>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {meta.title} <span className="tabular-nums">{head.no}</span>
            </span>
            <Badge {...head.badge} />
          </span>
        }
        subtitle={
          <Link className="inline-flex items-center gap-1 font-medium text-muted-foreground transition-colors hover:text-foreground" href={docHref(k)}>
            <ArrowLeftIcon className="size-4" aria-hidden /> All {meta.plural.toLowerCase()}
          </Link>
        }
        actions={
          <DocActions
            kind={k}
            id={head.id}
            no={head.no}
            status={head.status}
            closed={Boolean(head.closed)}
            next={nextSteps(k, head, lines)}
            assign={
              k === "sales_invoice" && head.status === "submitted" && !head.delivered && !head.del_status ? (
                <AssignDelivery invoiceId={head.id} no={head.no} customer={String(head.party)} men={men} />
              ) : null
            }
            printable={k === "sales_invoice" || k === "purchase_order" || k === "grn"}
            extra={business ? <InvoiceLayoutButton business={business} /> : null}
          />
        }
      />


      {isPay && (
        <div className="mb-4 flex items-center gap-4 rounded-xl border border-emerald-200 bg-emerald-50/60 px-5 py-4 shadow-xs dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <span className="hidden size-11 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 sm:flex dark:bg-emerald-500/20 dark:text-emerald-300" aria-hidden>
            {k === "supplier_payment" ? <HandCoinsIcon className="size-5" /> : <BanknoteIcon className="size-5" />}
          </span>
          <div className="min-w-0">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              <Money v={n(head.total)} />
            </div>
            <div className="mt-0.5 text-sm text-muted-foreground">
              {k === "supplier_payment" ? "Paid to" : "Received from"}{" "}
              <b className="text-foreground">{meta.party === "customer" ? <CustomerLink id={head.party_id as number} name={String(head.party)} /> : String(head.party)}</b> by{" "}
              <b className="capitalize text-foreground">{String(head.extra ?? "")}</b> on <b className="text-foreground">{String(head.date)}</b>
              {head.reference ? (
                <>
                  {" "}
                  · Ref <b className="text-foreground">{String(head.reference)}</b>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 p-5 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="Date">{String(head.date)}</Field>
          {head.party ? (
            <Field label={meta.party === "supplier" ? "Supplier" : meta.party === "customer" ? "Customer" : "Warehouse"}>
              {meta.party === "customer" ? (
                <>
                  <CustomerLink id={head.party_id as number} name={String(head.party)} />
                  <Link
                    className="mt-1 inline-flex items-center gap-1 text-xs font-normal text-muted-foreground hover:text-sky-700 hover:underline"
                    href={`/customers/${String(head.party_id)}/ledger`}
                  >
                    <BookOpenIcon className="size-3.5" aria-hidden /> View credit ledger
                  </Link>
                </>
              ) : (
                String(head.party)
              )}
            </Field>
          ) : null}
          {head.due_date ? <Field label="Due date">{String(head.due_date)}</Field> : null}
          {head.total !== null && head.total !== undefined && <Field label={k === "receipt" || k === "supplier_payment" ? "Amount" : "Total"}><Money v={n(head.total)} /></Field>}
          {head.open !== undefined && <Field label="Still to pay"><Money v={n(head.open)} /></Field>}
          {k === "sales_invoice" && n(head.to_receive) > 0 && (
            <Field label="Collected by delivery man">
              <span className="text-sky-700">
                <Money v={n(head.to_receive)} />
              </span>{" "}
              <span className="text-xs font-normal text-muted-foreground">{String(head.col_man ?? "")} · not received yet</span>
            </Field>
          )}
          {n(head.paid_now) > 0 && (
            <Field label="Paid on delivery">
              <span className="text-emerald-700">
                <Money v={n(head.paid_now)} />
              </span>{" "}
              <span className="text-xs font-normal capitalize text-muted-foreground">{String(head.paid_method ?? "cash")}</span>
            </Field>
          )}
          {k === "sales_invoice" && head.status === "submitted" && (
            <Field label="Margin">
              {fmtMoney(n(head.total) - n(head.cost))}{" "}
              <span className="text-xs text-muted-foreground">({n(head.total) ? Math.round(((n(head.total) - n(head.cost)) / n(head.total)) * 100) : 0}%)</span>
            </Field>
          )}
          {head.extra && k !== "purchase_order" ? <Field label={k === "sales_return" ? "Against invoice" : k === "purchase_bill" ? "Supplier bill no." : k === "stock_adjustment" ? "Reason" : k === "receipt" || k === "supplier_payment" ? "Method" : "Salesperson"}>{String(head.extra)}</Field> : null}
          {head.reference ? <Field label="Reference">{String(head.reference)}</Field> : null}
          {head.supplier_ref ? <Field label="Challan no.">{String(head.supplier_ref)}</Field> : null}
          {head.reason && k === "sales_return" ? <Field label="Reason">{String(head.reason)}</Field> : null}
          {head.remarks ? <Field label="Remarks">{String(head.remarks)}</Field> : null}
          {headFields.map((f) => {
            const v = headValues[String(f.id)];
            const c = headCharges.find((x) => x.id === f.id);
            return (
              <Field key={f.id} label={f.label}>
                {v !== undefined && v !== null && v !== "" ? fmtValue(f, v) : "—"}
                {c && c.amount !== 0 && f.type === "percent" ? <span className="ml-1 text-xs text-muted-foreground">({fmtMoney(c.amount)})</span> : null}
              </Field>
            );
          })}
          {k === "sales_order" && head.loc_type ? (
            <Field label="Location">
              <OrderLocationView loc={head} />
            </Field>
          ) : null}
        </div>
      </Card>

      {lines.length > 0 && (
        <Card
          className="mb-4"
          title={
            <CardHeading icon={ReceiptTextIcon} right={<span className="text-xs font-normal text-muted-foreground">{lines.length} {lines.length === 1 ? "line" : "lines"}</span>}>
              Items
            </CardHeading>
          }
        >
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="w-10">#</th>
                  <th>Item</th>
                  <th className="num">
                    {hasFreeCol ? (
                      <span className="inline-flex items-center gap-1">
                        Qty <span className="font-normal normal-case text-muted-foreground">(paid + free</span>
                        <GiftIcon className="size-3.5 text-emerald-600" aria-hidden />
                        <span className="-ml-1 font-normal normal-case text-muted-foreground">)</span>
                      </span>
                    ) : (
                      "Qty"
                    )}
                  </th>
                  {k === "grn" && <th className="num">Rejected</th>}
                  {prog && <th className="num">{prog[1]}</th>}
                  {showPending && <th className="num">{pendLabel}</th>}
                  {hasBatchCol && <th>Batch / expiry</th>}
                  {k === "sales_return" && <th>Condition</th>}
                  {customCols.map((f) => (
                    <th key={f.id} className={f.type === "text" || f.type === "select" ? "" : "num whitespace-nowrap"}>
                      {f.label}
                    </th>
                  ))}
                  {isSale ? (
                    <>
                      <th className="num">Bonus</th>
                      <th className="num">T.P</th>
                      <th className="num">Disc %</th>
                      <th className="num whitespace-nowrap">Net Rate</th>
                      <th className="num whitespace-nowrap">Sale Tax</th>
                      <th className="num whitespace-nowrap">AWH Tax</th>
                    </>
                  ) : (
                    hasMoneyLines && <th className="num">{rateLabel(k)}</th>
                  )}
                  {hasMoneyLines && <th className="num whitespace-nowrap">{isSale ? "Net Amount" : "Amount"}</th>}
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const ppc = n(l.pcs_per_carton) || 1;
                  const qty = n(l.qty);
                  const done = prog ? n(l[prog[0]]) : 0;
                  const pct = qty ? Math.min(100, Math.round((done / qty) * 100)) : 0;
                  const pending = Math.max(0, qty - done);
                  const free = hasFreeCol ? n(l.free_qty) : 0;
                  const lcustom = (l.custom ?? {}) as CustomValues;
                  const lcharges = (l.charges ?? []) as ChargeSnap[];
                  const sp = isSale
                    ? calcLine(
                        { qty, rate: n(l.tp), discPct: n(l.disc_pct), taxPct: n(l.tax_pct), awhPct: n(l.awh_pct), bonus: n(l.bonus_qty), sales: true },
                        setup.fields,
                        lcustom,
                        { fixed: lcharges },
                      )
                    : null;
                  const pctText = (v: number, amt: number) => (v ? `${amt ? fmtMoney(amt) : ""} (${v}%)` : "—");
                  return (
                    <tr key={String(l.id)}>
                      <td className="text-muted-foreground/70 tabular-nums">{i + 1}</td>
                      <td>
                        <div className="font-medium text-foreground">{String(l.item_name)}</div>
                        <div className="text-xs text-muted-foreground">
                          {isSale && l.generic_name ? String(l.generic_name) : String(l.item_code)}
                          {ppc > 1 ? ` · ${ppc} pcs/ctn` : ""}
                        </div>
                      </td>
                      <td className="num whitespace-nowrap">
                        <QtyBreakdown paid={qty} free={free} ppc={ppc} totalLabel={k === "grn" ? "received" : k === "purchase_order" ? "ordered" : "total"} />
                      </td>
                      {k === "grn" && <td className="num whitespace-nowrap">{n(l.rejected_qty) ? fmtQty(n(l.rejected_qty), ppc) : <span className="text-muted-foreground/40">—</span>}</td>}
                      {prog && (
                        <td className="num whitespace-nowrap">
                          <div className={done >= qty && k !== "sales_invoice" ? "font-medium text-emerald-700" : ""}>
                            {done ? fmtQty(done, ppc) : <span className="text-muted-foreground/40">—</span>}
                          </div>
                          {k !== "sales_invoice" && (
                            <div className="ml-auto mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-muted" title={`${pct}%`}>
                              <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-sky-500"}`} style={{ width: `${pct}%` }} />
                            </div>
                          )}
                          {free > 0 && (
                            <div className="mt-1 text-[11px] leading-snug text-muted-foreground">
                              of {fmtQty(qty, ppc)} paid
                              {k === "grn" && <div className="text-emerald-700">free is never billed</div>}
                              {k === "purchase_order" && (
                                <div className="text-emerald-700">
                                  + {fmtQty(n(l.free_received), ppc)} of {fmtQty(free, ppc)} free
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                      )}
                      {showPending && (
                        <td className="num whitespace-nowrap">
                          {pending ? <span className="font-medium text-amber-700">{fmtQty(pending, ppc)}</span> : <span className="text-emerald-700">Done</span>}
                        </td>
                      )}
                      {hasBatchCol && <td className="text-xs text-muted-foreground">{l.batch ? String(l.batch) : l.has_batch && isSale ? "Auto (soonest expiry)" : ""}</td>}
                      {k === "sales_return" && <td className="capitalize">{String(l.condition)}</td>}
                      {customCols.map((f) => {
                        const c = lcharges.find((x) => x.id === f.id);
                        const v = lcustom[String(f.id)];
                        return (
                          <td key={f.id} className={f.type === "text" || f.type === "select" ? "" : "num whitespace-nowrap"}>
                            {v !== undefined && v !== null && v !== "" ? fmtValue(f, v) : c ? fmtMoney(c.amount) : <span className="text-muted-foreground/40">—</span>}
                            {c && f.type === "percent" && c.amount !== 0 && <div className="text-xs text-muted-foreground">{fmtMoney(c.amount)}</div>}
                          </td>
                        );
                      })}
                      {sp && (
                        <>
                          <td className="num whitespace-nowrap">{n(l.bonus_qty) ? n(l.bonus_qty) : <span className="text-muted-foreground/40">—</span>}</td>
                          {/* Business rule: a bonus line shows its T.P (Net Rate 0); a line without bonus shows its Net Rate (T.P 0). */}
                          <td className="num whitespace-nowrap">{fmtMoney(n(l.bonus_qty) ? n(l.tp) : 0)}</td>
                          <td className="num whitespace-nowrap">{n(l.disc_pct) ? `${n(l.disc_pct)}%` : <span className="text-muted-foreground/40">—</span>}</td>
                          <td className="num whitespace-nowrap">{fmtMoney(n(l.bonus_qty) ? 0 : sp.netRate)}</td>
                          <td className="num whitespace-nowrap text-xs">{pctText(n(l.tax_pct), sp.tax)}</td>
                          <td className="num whitespace-nowrap text-xs">{pctText(n(l.awh_pct), sp.awh)}</td>
                        </>
                      )}
                      {hasMoneyLines && !sp && (
                        <td className="num whitespace-nowrap">
                          <div>{fmtMoney(n(l.rate))}</div>
                          {ppc > 1 && <div className="text-xs text-muted-foreground">{fmtMoney(n(l.rate) * ppc)}/ctn</div>}
                          {n(l.disc_pct) > 0 && (
                            <div className="text-xs text-amber-700">
                              − {n(l.disc_pct)}% = {fmtMoney(n(l.rate) * (1 - n(l.disc_pct) / 100))}/pc
                            </div>
                          )}
                          {free > 0 && qty > 0 && (
                            <div className="text-xs text-emerald-700" title="Paid amount spread over paid + free pieces">
                              with free: {fmtMoney(n(l.amount) / (qty + free))}/pc
                            </div>
                          )}
                        </td>
                      )}
                      {hasMoneyLines && (
                        <td className="num whitespace-nowrap font-medium">
                          {fmtMoney(n(l.amount))}
                          {lcharges
                            .filter((c) => c.amount && c.role !== "commission")
                            .map((c) => (
                              <div key={c.id} className="text-xs font-normal text-muted-foreground">
                                {c.role === "discount" ? "−" : "+"} {c.label} {fmtMoney(c.amount)}
                              </div>
                            ))}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              {hasMoneyLines && (
                <tfoot>
                  <tr>
                    <td
                      colSpan={
                        3 +
                        (k === "grn" ? 1 : 0) +
                        (prog ? 1 : 0) +
                        (showPending ? 1 : 0) +
                        (hasBatchCol ? 1 : 0) +
                        (k === "sales_return" ? 1 : 0) +
                        (isSale ? 6 : 1) +
                        customCols.length
                      }
                      className="text-right text-muted-foreground"
                    >
                      Total ({lines.length} {lines.length === 1 ? "item" : "items"})
                      {totalFree > 0 &&
                        (() => {
                          const t = freeTotalsText(lines.map((l) => ({ paid: n(l.qty), free: n(l.free_qty), ppc: n(l.pcs_per_carton) || 1 })));
                          return (
                            <span className="ml-2">
                              · {t.paid} paid <span className="text-emerald-700">+ {t.free} free 🎁 (not charged)</span>{" "}
                              <span className="font-medium text-foreground">= {t.total}</span>
                            </span>
                          );
                        })()}
                    </td>
                    <td className="num whitespace-nowrap text-base">{fmtMoney(totalAmount)}</td>
                  </tr>
                  {headCharges
                    .filter((c) => c.amount)
                    .map((c) => (
                      <tr key={c.id}>
                        <td colSpan={3 + (k === "grn" ? 1 : 0) + (prog ? 1 : 0) + (showPending ? 1 : 0) + (hasBatchCol ? 1 : 0) + (isSale ? 6 : 1) + customCols.length} className="text-right text-muted-foreground">
                          {c.label}
                          {c.pct !== null ? ` (${c.pct}%)` : ""}
                        </td>
                        <td className="num whitespace-nowrap">
                          {c.role === "discount" ? "−" : "+"} {fmtMoney(c.amount)}
                        </td>
                      </tr>
                    ))}
                  {headCharges.some((c) => c.amount) && (
                    <tr>
                      <td colSpan={3 + (k === "grn" ? 1 : 0) + (prog ? 1 : 0) + (showPending ? 1 : 0) + (hasBatchCol ? 1 : 0) + (isSale ? 6 : 1) + customCols.length} className="text-right font-medium">
                        Total
                      </td>
                      <td className="num whitespace-nowrap text-base font-semibold">{fmtMoney(n(head.total))}</td>
                    </tr>
                  )}
                </tfoot>
              )}
            </table>
          </div>
        </Card>
      )}

      {/* Attachments sit right after the lines for every kind (payments call them "Payment proof"). */}
      <Card
        className="no-print mb-4"
        title={<CardHeading icon={PaperclipIcon}>{`${isPay ? "Payment proof" : "Attachments"}${files.length ? ` (${files.length})` : ""}`}</CardHeading>}
      >
        <DocAttachments kind={k} id={head.id} initial={files} />
      </Card>

      {isPay && (
        <Card title={<CardHeading icon={ReceiptTextIcon}>{k === "receipt" ? "Invoices paid" : "Bills paid"}</CardHeading>} className="mb-4">
          {allocations.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted-foreground">
              {head.status === "draft" ? "Applied when submitted, oldest due first." : "Not applied to any bill."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <tbody>
                  {allocations.map((a) => (
                    <tr key={String(a.doc_id)}>
                      <td>
                        <Link className="font-medium text-sky-700 underline-offset-4 hover:underline dark:text-sky-400" href={docHref(k === "receipt" ? "sales_invoice" : "purchase_bill", Number(a.doc_id))}>
                          {String(a.no)}
                        </Link>
                      </td>
                      <td className="num">
                        <Money v={n(a.amount)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {head.status === "submitted" && advance > 0 && (
            <div className="flex justify-between gap-3 border-t bg-amber-50/60 px-4 py-2.5 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
              <span>Kept as advance (not yet applied to a bill)</span>
              <span className="font-medium tabular-nums">
                <Money v={advance} />
              </span>
            </div>
          )}
        </Card>
      )}

      {k === "sales_order" && head.status === "submitted" && (
        <Card title={<CardHeading icon={ReceiptTextIcon}>Invoices</CardHeading>}>
          {orderInvoices.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">Not invoiced yet. Use “Create Invoice” above to bill this order and send the goods out.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Date</th>
                    <th className="num">Amount</th>
                    <th className="num">To pay</th>
                    <th>Payment</th>
                    <th>Delivery</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {orderInvoices.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <Link className="font-medium text-sky-700 underline-offset-2 hover:underline" href={docHref("sales_invoice", i.id)}>
                          {i.no}
                        </Link>
                        {i.returns.length > 0 && (
                          <div className="text-xs text-amber-700">
                            Returned {fmtMoney(i.returns.reduce((t, x) => t + x.total, 0))}:{" "}
                            {i.returns.map((x, j) => (
                              <span key={x.id}>
                                {j > 0 && ", "}
                                <Link className="hover:underline" href={docHref("sales_return", x.id)}>
                                  {x.no}
                                </Link>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-muted-foreground">{i.date}</td>
                      <td className="num">{i.total === null ? "" : <Money v={i.total} />}</td>
                      <td className="num">{(i.open ?? 0) > 0 ? <Money v={i.open ?? 0} /> : <span className="text-muted-foreground/40">—</span>}</td>
                      <td>
                        <Badge {...i.badge} />
                      </td>
                      <td>
                        {i.delivery && <Badge {...INVOICE_DELIVERY[i.delivery.state]} />}
                        {i.delivery?.man && <div className="mt-0.5 text-xs text-muted-foreground">with {i.delivery.man}</div>}
                        {i.toReceive > 0 && <div className="mt-1 text-xs text-sky-700">{i.collectedBy ?? "Delivery man"} collected {fmtMoney(i.toReceive)}</div>}
                      </td>
                      <td className="num whitespace-nowrap">
                        {i.delivery?.state === "not_delivered" ? (
                          <AssignDelivery invoiceId={i.id} no={i.no} customer={String(head.party)} men={men} />
                        ) : (i.open ?? 0) > 0 && (i.delivery?.state === "delivered" || i.delivery?.state === "partial") ? (
                          <Link className="btn h-7 px-2 text-xs" href={`${docHref("receipt")}/new?from=${i.id}`}>
                            <HandCoinsIcon className="size-3.5" /> Receive payment
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {related.length > 0 && (
        <Card title={<CardHeading icon={Link2Icon}>Linked documents</CardHeading>}>
          {/* Timeline of documents this one came from / led to. */}
          <ol className="relative px-4 py-3">
            {related.map((r, i) => (
              <li key={`${r.kind}-${r.id}`} className="relative flex gap-3 pb-3 last:pb-0">
                {i < related.length - 1 && <span className="absolute top-6 bottom-0 left-[11px] w-px bg-border" aria-hidden />}
                <span className="relative mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border bg-card text-sky-600" aria-hidden>
                  <span className="size-2 rounded-full bg-sky-500" />
                </span>
                <Link
                  className="group -my-1 flex min-w-0 flex-1 items-center justify-between gap-3 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted/60"
                  href={docHref(r.kind, r.id)}
                >
                  <span className="min-w-0 truncate">
                    <span className="text-muted-foreground">{DOC_META[r.kind].title}</span>{" "}
                    <span className="font-medium text-sky-700 group-hover:underline dark:text-sky-400">{r.no}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground capitalize">
                    {r.status}
                    <ArrowRightIcon className="size-3.5 opacity-50 transition group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      )}
      </div>
    </>
  );
}
