import type { Metadata } from "next";
import { connection } from "next/server";
import { HandCoinsIcon, LandmarkIcon, ReceiptTextIcon } from "lucide-react";
import { PeriodFilterBar } from "@/components/PeriodFilterBar";
import { ReportEmpty, ReportSection, ReportTable } from "@/components/ReportKit";
import { PageHeader } from "@/components/ui";
import { FIELD_ROLES, isFieldRole } from "@/lib/doc-fields";
import { fmtMoney } from "@/lib/docs-meta";
import { periodPresets, periodText, resolvePeriod } from "@/lib/period";
import { requireAdmin } from "@/server/auth/dal";
import { taxReport, type TaxLine } from "@/server/tax-report";
import { today } from "@/server/util";

export const metadata: Metadata = { title: "Taxes & charges · Bayyan" };
const BASE = "/reports/taxes";

function Table({ rows }: { rows: TaxLine[] }) {
  const sum = (role: string) => rows.filter((r) => r.role === role).reduce((t, r) => t + r.amount, 0);
  return (
    <ReportTable>
      <thead>
        <tr>
          <th>Column</th>
          <th>Kind</th>
          <th className="num">Documents</th>
          <th className="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <td className="font-medium">{r.label}</td>
            <td>{isFieldRole(r.role) ? FIELD_ROLES[r.role] : r.role}</td>
            <td className="num">{r.docs}</td>
            <td className="num font-medium">{fmtMoney(r.amount)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        {(["tax", "discount", "charge", "commission"] as const)
          .filter((role) => rows.some((r) => r.role === role))
          .map((role) => (
            <tr key={role}>
              <td colSpan={3} className="text-right">
                Total {FIELD_ROLES[role].toLowerCase()}
              </td>
              <td className="num font-semibold">{fmtMoney(sum(role))}</td>
            </tr>
          ))}
      </tfoot>
    </ReportTable>
  );
}

export default async function TaxesPage({ searchParams }: PageProps<"/reports/taxes">) {
  await connection();
  await requireAdmin();
  const sp = await searchParams;
  const t = today();
  const range = resolvePeriod(sp, t, true, "month");
  const { items, commission } = await taxReport(range.from, range.to);
  const sales = items.filter((i) => i.side === "sales");
  const buys = items.filter((i) => i.side === "purchases");

  return (
    <div>
      <PageHeader title="Taxes & charges" subtitle={periodText(range)} />
      <PeriodFilterBar action={BASE} presets={periodPresets(t, true)} value={range} hidden={{}} resetHref={null} />

      <ReportSection title="Sales invoices" icon={LandmarkIcon}>
        {sales.length ? <Table rows={sales} /> : <ReportEmpty title="Nothing in this period" />}
      </ReportSection>

      <ReportSection title="Purchase bills" icon={ReceiptTextIcon}>
        {buys.length ? <Table rows={buys} /> : <ReportEmpty title="Nothing in this period" />}
      </ReportSection>

      {commission.length > 0 && (
        <ReportSection title="Commission" icon={HandCoinsIcon}>
          <ReportTable>
            <thead>
              <tr>
                <th>Salesperson</th>
                <th className="num">Invoices</th>
                <th className="num">Sales</th>
                <th className="num">Commission</th>
              </tr>
            </thead>
            <tbody>
              {commission.map((c) => (
                <tr key={c.salesperson}>
                  <td className="font-medium">{c.salesperson}</td>
                  <td className="num">{c.invoices}</td>
                  <td className="num">{fmtMoney(c.sales)}</td>
                  <td className="num font-semibold">{fmtMoney(c.commission)}</td>
                </tr>
              ))}
            </tbody>
          </ReportTable>
        </ReportSection>
      )}
    </div>
  );
}
