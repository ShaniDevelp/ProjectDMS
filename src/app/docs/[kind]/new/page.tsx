import Link from "next/link";
import { notFound } from "next/navigation";
import { DocForm } from "@/components/DocForm";
import { StockAdjustForm } from "@/components/StockAdjustForm";
import { PageHeader } from "@/components/ui";
import { DOC_META, docHref, isDocKind } from "@/lib/docs-meta";
import { requireAdmin } from "@/server/auth/dal";
import { collectorSalespersonId } from "@/server/collector";
import { deliveryMen } from "@/server/delivery";
import { formOptions, prefill } from "@/server/queries";

export default async function NewDocPage({ params, searchParams }: PageProps<"/docs/[kind]/new">) {
  const { kind } = await params;
  if (!isDocKind(kind)) notFound();
  const sp = await searchParams;
  const from = Number(sp.from) || null;
  const [allOptions, pre] = await Promise.all([formOptions(), from ? prefill(kind, from) : Promise.resolve(null)]);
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
        <PageHeader title="Adjust stock" subtitle="Add stock that came in, or remove goods that are damaged, expired or lost." />
        <StockAdjustForm
          options={options}
          initial={{ reason: str(sp.reason), warehouseId: str(sp.wh), itemId: str(sp.item), batchId: str(sp.batch) }}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={`New ${meta.title}`}
        subtitle={pre ? `From ${String(pre.header.sourceNo)}` : meta.blurb}
      />
      <DocForm kind={kind} options={options} prefill={pre} defaults={{
          customerId: typeof sp.customer === "string" ? sp.customer : undefined,
          supplierId: typeof sp.supplier === "string" ? sp.supplier : undefined,
        }} />
    </>
  );
}
