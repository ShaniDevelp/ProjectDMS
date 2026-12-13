import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CUSTOMER_TYPE_SUGGESTIONS, MasterForm } from "@/components/MasterForm";
import { RepNotLinked } from "@/components/RepNotLinked";
import { Card, PageHeader } from "@/components/ui";
import { requireRep } from "@/server/auth/dal";
import { repAreas } from "@/server/rep";

export const metadata: Metadata = { title: "Add shop · Bayyan" };

/** A salesperson adds a shop in one of their areas. Credit terms are left to the admin (starts as cash only). */
export default async function RepNewShopPage() {
  const me = await requireRep();
  if (!me.salespersonId) return <RepNotLinked />;
  const areas = await repAreas(me.salespersonId);
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Add shop"
        subtitle={
          <Link className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground" href="/rep/shops">
            <ArrowLeftIcon className="size-4" aria-hidden /> My shops
          </Link>
        }
      />
      <Card>
        <div className="px-4 py-4">
          <MasterForm kind="customers" rep initial={null} editId={null} territories={areas} customerTypes={CUSTOMER_TYPE_SUGGESTIONS} returnHref="/rep/shops" />
        </div>
      </Card>
    </div>
  );
}
