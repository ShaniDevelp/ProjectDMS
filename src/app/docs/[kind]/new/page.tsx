import Link from "next/link";
import { notFound } from "next/navigation";
import { DocForm } from "@/components/DocForm";
import { StockAdjustForm } from "@/components/StockAdjustForm";
import { PageHeader } from "@/components/ui";
import { DOC_META, docHref, isDocKind } from "@/lib/docs-meta";
import { requireAdmin } from "@/server/auth/dal";
import { collectorSalespersonId } from "@/server/collector";
import { deliveryMen } from "@/server/delivery";
import { docSetup } from "@/server/doc-fields";
import { formOptions, lastSupplierOf, prefill, shortOrderLines } from "@/server/queries";

export default async function NewDocPage({ params, searchParams }: PageProps<"/docs/[kind]/new">) {
  const { kind } = await params;
  if (!isDocKind(kind)) notFound();
  const sp = await searchParams;
  const from = Number(sp.from) || null;
  const [allOptions, pre, setup] = await Promise.all([formOptions(), from ? prefill(kind, from) : Promise.resolve(null), docSetup(kind)]);
  let options = allOptions;
  if (kind === "receipt") {
    // "Collected by" lists the delivery men only.
    const admin = await requireAdmin();
    const ids = new Set(await Promise.all((await deliveryMen(admin.distributorId)).map((m) => collectorSalespersonId(m.name))));
    options = { ...allOptions, salespersons: allOptions.salespersons.filter((s) => ids.has(Number(s.id))) };
  }
  const meta = DOC_META[kind];

  const needsSource = kind === "purchase_bill" || kind === "sales_return";
  if (needsSource && !pre) {
    return (
      <>
        <PageHeader title={`New ${meta.title}`} />
        <p className="rounded-xl border bg-card px-4 py-5 text-sm text-muted-foreground shadow-xs">
          A {meta.title.toLowerCase()} is created from its source document.{" "}
          <Link className="font-medium text-primary underline underline-offset-2" href={docHref(kind === "purchase_bill" ? "grn" : "sales_invoice")}>
            Pick one here
          </Link>
          .
        </p>
      </>
    );
  }

  if (kind === "stock_adjustment") {
    const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
    return (
      <>
        <PageHeader title="Adjust stock" />
        <StockAdjustForm
          options={options}
          initial={{ reason: str(sp.reason), warehouseId: str(sp.wh), itemId: str(sp.item), batchId: str(sp.batch) }}
        />
      </>
    );
  }

  // "?add=12:50,13:20": start with these items and qty (pcs), e.g. stock a sales order is short of.
  let addLines =
    typeof sp.add === "string"
      ? sp.add
          .split(",")
          .map((p) => p.split(":"))
          .map(([id, q]) => ({ itemId: String(Number(id) || ""), qty: Math.max(0, Math.floor(Number(q) || 0)) }))
          .filter((l) => l.itemId && l.qty > 0)
      : [];
  // From "Out of stock items": only what is still short now, so the same stock isn't ordered twice.
  if (kind === "purchase_order" && sp.short === "1" && addLines.length) {
    const left = new Map<string, number>();
    for (const l of await shortOrderLines()) left.set(String(l.itemId), (left.get(String(l.itemId)) ?? 0) + l.short);
    addLines = addLines.map((l) => ({ ...l, qty: Math.min(l.qty, left.get(l.itemId) ?? 0) })).filter((l) => l.qty > 0);
    if (!addLines.length)
      return (
        <>
          <PageHeader title={`New ${meta.title}`} />
          <p className="rounded-xl border bg-card px-4 py-5 text-sm text-muted-foreground shadow-xs">
            These items are already on a purchase order.{" "}
            <Link className="font-medium text-primary underline underline-offset-2" href={docHref("purchase_order")}>
              See purchase orders
            </Link>
            .
          </p>
        </>
      );
  }
  const supplierId =
    typeof sp.supplier === "string"
      ? sp.supplier
      : kind === "purchase_order" && addLines.length
        ? await lastSupplierOf(addLines.map((l) => Number(l.itemId)))
        : undefined;

  return (
    <>
      <PageHeader
        title={`New ${meta.title}`}
        subtitle={pre ? `From ${String(pre.header.sourceNo)}` : undefined}
      />
      <DocForm kind={kind} options={options} prefill={pre} setup={setup} defaults={{
          customerId: typeof sp.customer === "string" ? sp.customer : undefined,
          supplierId,
          lines: addLines,
        }} />
    </>
  );
}
