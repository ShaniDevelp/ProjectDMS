import { ArrowLeftIcon, ArrowRightIcon, BanknoteIcon, BookOpenIcon, ClipboardListIcon, PencilIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CardHeading } from "@/components/DmsListKit";
import { Card, Field, Money, PageHeader } from "@/components/ui";
import { fmtMoney } from "@/lib/docs-meta";
import { customerStatement } from "@/server/queries";

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const { id } = await params;
  const st = await customerStatement(Number(id));
  if (!st) notFound();
  const c = st.customer;
  const cr = st.credit;
  const headroom = cr.creditLimit === null ? null : cr.creditLimit - cr.exposure;
  return (
    <>
      <PageHeader
        title={String(c.name)}
        subtitle={
          <Link className="inline-flex items-center gap-1 font-medium text-muted-foreground transition-colors hover:text-foreground" href="/masters/customers">
            <ArrowLeftIcon className="size-4" aria-hidden /> Customers
          </Link>
        }
        actions={
          <>
            <Link className="btn-primary" href="/docs/sales_order/new">
              <ClipboardListIcon /> Order
            </Link>
            <Link className="btn" href={`/docs/receipt/new?customer=${c.id}`}>
              <BanknoteIcon /> Receipt
            </Link>
            <Link className="btn" href={`/customers/${c.id}/ledger`}>
              <BookOpenIcon /> Credit ledger
            </Link>
            <Link className="btn" href={`/masters/customers?edit=${c.id}`}>
              <PencilIcon /> Edit
            </Link>
          </>
        }
      />
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title={<CardHeading>Shop details</CardHeading>}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-5 p-5 sm:grid-cols-3">
            <Field label="Type">{String(c.customer_type ?? "—")}</Field>
            <Field label="Owner">{String(c.owner_name ?? "—")}</Field>
            <Field label="Phone">{String(c.phone ?? "—")}</Field>
            <Field label="Area">{String(c.territory ?? "—")}</Field>
            <Field label="Salesperson">{String(c.salesperson ?? "—")}</Field>
            <Field label="Credit days">{String(c.credit_days)}</Field>
          </div>
        </Card>
        <Card title={<CardHeading>Credit</CardHeading>}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-5 p-5 sm:grid-cols-3">
            <Field label="Owes now">
              <Money v={cr.balance} />
            </Field>
            <Field label="Open orders">
              <Money v={cr.openOrders} />
            </Field>
            <Field label="Credit limit">{cr.creditLimit === null ? "No limit" : fmtMoney(cr.creditLimit)}</Field>
            <Field label="Room left">
              {headroom === null ? "—" : <span className={headroom < 0 ? "text-red-700" : ""}>{fmtMoney(headroom)}</span>}
            </Field>
            <Field label="Overdue">
              {cr.overdueCount ? (
                <span className="text-red-700">
                  {cr.overdueCount} bill(s), {fmtMoney(cr.overdueAmount)}
                </span>
              ) : (
                "None"
              )}
            </Field>
          </div>
        </Card>
      </div>
      <Link
        href={`/customers/${c.id}/ledger`}
        className="group flex items-center justify-between gap-4 rounded-xl border border-sky-200 bg-sky-50 px-5 py-4 shadow-xs transition hover:border-sky-300 hover:bg-sky-100 hover:shadow-md dark:border-sky-500/30 dark:bg-sky-500/10 dark:hover:bg-sky-500/20"
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300" aria-hidden>
            <BookOpenIcon className="size-5" />
          </span>
          <div>
            <div className="font-semibold text-sky-900 dark:text-sky-100">Credit ledger (khata)</div>
            <div className="text-sm text-sky-800/80 dark:text-sky-200/80">
              Every bill, payment and return with running balance, unpaid bills and how late they are. {st.entries.length} entr{st.entries.length === 1 ? "y" : "ies"} so far.
            </div>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-sky-700 dark:text-sky-300">
          Open <ArrowRightIcon className="size-4 transition group-hover:translate-x-0.5" aria-hidden />
        </span>
      </Link>
    </>
  );
}
