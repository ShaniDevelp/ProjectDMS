import { CircleCheckIcon, InfoIcon, SparklesIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { sql } from "drizzle-orm";
import { ReorderSupplierCard } from "@/components/ReorderSupplierCard";
import { EmptyState } from "@/components/DmsListKit";
import { Chips, PageHeader, Summary } from "@/components/ui";
import { db } from "@/db";
import { fmtMoney } from "@/lib/docs-meta";
import { requireAdmin } from "@/server/auth/dal";
import { COVER_CHOICES, DEFAULT_SETTINGS, reorderSuggestions, SAFETY_DAYS, WINDOW_CHOICES } from "@/server/reorder";

export const metadata: Metadata = { title: "Smart reorder · Bayyan" };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const pick = <T extends number>(v: string, choices: readonly T[], dflt: T): T => (choices.includes(Number(v) as T) ? (Number(v) as T) : dflt);

export default async function ReorderPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  await connection();
  const sp = await searchParams;
  const windowDays = pick(one(sp.window), WINDOW_CHOICES, DEFAULT_SETTINGS.windowDays as (typeof WINDOW_CHOICES)[number]);
  const coverDays = pick(one(sp.cover), COVER_CHOICES, DEFAULT_SETTINGS.coverDays as (typeof COVER_CHOICES)[number]);
  const href = (p: { window?: number; cover?: number }) => `/reorder?window=${p.window ?? windowDays}&cover=${p.cover ?? coverDays}`;

  const [data, whs, sups] = await Promise.all([
    reorderSuggestions({ windowDays, coverDays }),
    db.execute(sql`SELECT id, name FROM warehouses WHERE active AND kind = 'godown' ORDER BY name`),
    db.execute(sql`SELECT id, name FROM suppliers ORDER BY name`),
  ]);
  const warehouses = whs.rows.map((r) => ({ id: Number(r.id), name: String(r.name) }));
  const suppliers = sups.rows.map((r) => ({ id: Number(r.id), name: String(r.name) }));

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <SparklesIcon className="size-6 text-sky-600" /> Smart reorder
          </span>
        }
        subtitle="What to buy, from whom, and how much, based on how fast each item sells. It only makes drafts; you confirm."
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="Items to order" value={data.count} hint={`out of ${data.checked} checked`} tone={data.count ? "amber" : "green"} />
        <Summary label="Urgent" value={data.urgent} hint="Out of stock, or runs out before delivery" tone={data.urgent ? "red" : "green"} />
        <Summary label="Suppliers" value={data.groups.length} hint="One draft purchase order each" />
        <Summary label="Suggested order value" value={fmtMoney(data.total)} hint="At last purchase rate" />
      </div>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <Chips
          label="Sales speed from:"
          items={WINDOW_CHOICES.map((w) => ({ key: `w${w}`, label: `Last ${w} days`, href: href({ window: w }), active: w === windowDays }))}
        />
        <Chips
          label="Order enough for:"
          items={COVER_CHOICES.map((c) => ({ key: `c${c}`, label: `${c} days`, href: href({ cover: c }), active: c === coverDays }))}
        />
        <div className="flex gap-2 px-3 py-2.5 text-xs text-muted-foreground">
          <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
          <span>
            An item shows up when stock plus what is already ordered will not last the supplier&apos;s delivery time + {SAFETY_DAYS} safety days (or it is at its
            reorder level). The suggestion buys enough for {coverDays} days after delivery, rounded up to whole cartons. Items already in a draft purchase order
            are counted, so nothing is ordered twice. Set each supplier&apos;s delivery days in{" "}
            <Link href="/masters/suppliers" className="font-medium text-sky-700 hover:underline">
              Suppliers
            </Link>
            .
          </span>
        </div>
      </section>

      {data.groups.length === 0 ? (
        <section className="rounded-xl border bg-card shadow-xs">
          <EmptyState icon={CircleCheckIcon} title="Nothing to order right now" tone="good">
            Every selling item has enough stock (or is already on order) to last until the next delivery.
          </EmptyState>
        </section>
      ) : (
        data.groups.map((g) => (
          <ReorderSupplierCard
            key={`${g.supplierId ?? "none"}-${g.lines.map((l) => `${l.itemId}:${l.qty}`).join(",")}`}
            supplierId={g.supplierId}
            supplier={g.supplier}
            leadDays={g.leadDays}
            warehouses={warehouses}
            suppliers={suppliers}
            lines={g.lines.map((l) => ({
              itemId: l.itemId,
              code: l.code,
              name: l.name,
              ppc: l.ppc,
              rate: l.rate,
              stock: l.stock,
              onOrder: l.onOrder,
              inDraft: l.inDraft,
              perDay: l.perDay,
              daysLeft: l.daysLeft,
              qty: l.qty,
              urgency: l.urgency,
            }))}
          />
        ))
      )}
    </div>
  );
}
