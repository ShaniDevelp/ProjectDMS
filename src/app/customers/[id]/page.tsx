import Link from "next/link";
import { notFound } from "next/navigation";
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
          <Link className="text-sky-700 hover:underline" href="/masters/customers">
            ← Customers
          </Link>
        }
        actions={
          <>
            <Link className="btn-primary" href="/docs/sales_order/new">
              + Order
            </Link>
            <Link className="btn" href={`/docs/receipt/new?customer=${c.id}`}>
              + Receipt
            </Link>
            <Link className="btn" href={`/customers/${c.id}/ledger`}>
              Credit ledger
            </Link>
            <Link className="btn" href={`/masters/customers?edit=${c.id}`}>
              Edit
            </Link>
          </>
        }
      />
      <Card className="mb-4">
        <div className="grid gap-4 p-4 sm:grid-cols-3 lg:grid-cols-5">
          <Field label="Type">{String(c.customer_type ?? "—")}</Field>
          <Field label="Owner">{String(c.owner_name ?? "—")}</Field>
          <Field label="Phone">{String(c.phone ?? "—")}</Field>
          <Field label="Area">{String(c.territory ?? "—")}</Field>
          <Field label="Salesperson">{String(c.salesperson ?? "—")}</Field>
          <Field label="Credit days">{String(c.credit_days)}</Field>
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
      <Link
        href={`/customers/${c.id}/ledger`}
        className="flex items-center justify-between gap-4 rounded-lg border border-sky-200 bg-sky-50 px-5 py-4 hover:bg-sky-100"
      >
        <div>
          <div className="font-semibold text-sky-900">Credit ledger (khata)</div>
          <div className="text-sm text-sky-800/80">
            Every bill, payment and return with running balance, unpaid bills and how late they are. {st.entries.length} entr{st.entries.length === 1 ? "y" : "ies"} so far.
          </div>
        </div>
        <span className="text-sm font-medium text-sky-700">Open →</span>
      </Link>
    </>
  );
}
