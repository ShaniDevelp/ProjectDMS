import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ColumnsManager } from "@/components/ColumnsManager";
import { PageHeader } from "@/components/ui";
import { isFieldDocKind } from "@/lib/doc-fields";
import { requireAdmin } from "@/server/auth/dal";
import { allFields, allLayouts } from "@/server/doc-fields";

export const metadata: Metadata = { title: "Document columns · Bayyan" };

export default async function ColumnsPage({ searchParams }: PageProps<"/settings/columns">) {
  await requireAdmin();
  const sp = await searchParams;
  const [fields, layouts, types] = await Promise.all([
    allFields(),
    allLayouts(),
    db.execute(sql`SELECT DISTINCT customer_type AS t FROM customers WHERE customer_type IS NOT NULL ORDER BY 1`),
  ]);
  const kind = typeof sp.doc === "string" && isFieldDocKind(sp.doc) ? sp.doc : "sales_invoice";
  return (
    <div>
      <PageHeader title="Document columns" />
      <ColumnsManager key={kind} kind={kind} fields={fields} layouts={layouts} customerTypes={types.rows.map((r) => String(r.t))} />
    </div>
  );
}
