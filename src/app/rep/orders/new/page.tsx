import { ArrowLeftIcon, StoreIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DocForm } from "@/components/DocForm";
import { RepNotLinked } from "@/components/RepNotLinked";
import { PageHeader } from "@/components/ui";
import { requireRep } from "@/server/auth/dal";
import { docSetup } from "@/server/doc-fields";
import { repFormOptions } from "@/server/rep";

export const metadata: Metadata = { title: "New order · Bayyan" };

export default async function RepNewOrderPage({ searchParams }: PageProps<"/rep/orders/new">) {
  const me = await requireRep();
  if (!me.salespersonId) return <RepNotLinked />;
  const sp = await searchParams;
  const [options, setup] = await Promise.all([repFormOptions(me.salespersonId, me), docSetup("sales_order")]);

  return (
    <>
      <PageHeader title="New order" />
      {options.customers.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <p className="flex items-start gap-2">
            <StoreIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>No shops are assigned to you yet. Ask your administrator to assign shops to you, then come back.</span>
          </p>
          <Link className="btn h-10" href="/rep">
            <ArrowLeftIcon /> Back home
          </Link>
        </div>
      ) : (
        <DocForm kind="sales_order" rep options={options} setup={setup} prefill={null} defaults={{ customerId: typeof sp.customer === "string" ? sp.customer : undefined }} />
      )}
    </>
  );
}
