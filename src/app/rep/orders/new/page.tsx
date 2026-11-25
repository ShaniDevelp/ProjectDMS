import type { Metadata } from "next";
import Link from "next/link";
import { DocForm } from "@/components/DocForm";
import { RepNotLinked } from "@/components/RepNotLinked";
import { PageHeader } from "@/components/ui";
import { requireRep } from "@/server/auth/dal";
import { repFormOptions } from "@/server/rep";

export const metadata: Metadata = { title: "New order · DMS" };

export default async function RepNewOrderPage({ searchParams }: PageProps<"/rep/orders/new">) {
  const me = await requireRep();
  if (!me.salespersonId) return <RepNotLinked />;
  const sp = await searchParams;
  const options = await repFormOptions(me.salespersonId, me);

  return (
    <>
      <PageHeader title="New order" subtitle="Book an order at a shop. It is confirmed straight away and your administrator is notified." />
      {options.customers.length === 0 ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          No shops are assigned to you yet. Ask your administrator to assign shops to you, then come back.{" "}
          <Link className="underline" href="/rep">
            Back home
          </Link>
        </p>
      ) : (
        <DocForm kind="sales_order" rep options={options} prefill={null} defaults={{ customerId: typeof sp.customer === "string" ? sp.customer : undefined }} />
      )}
    </>
  );
}
