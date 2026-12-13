import { BanIcon, MapPinIcon, PhoneIcon, PlusIcon, StoreIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/DmsListKit";
import { RepNotLinked } from "@/components/RepNotLinked";
import { PageHeader } from "@/components/ui";
import { fmtMoney } from "@/lib/docs-meta";
import { requireRep } from "@/server/auth/dal";
import { repShops } from "@/server/rep";

export const metadata: Metadata = { title: "My shops · Bayyan" };

export default async function RepShopsPage() {
  const me = await requireRep();
  if (!me.salespersonId) return <RepNotLinked />;
  const shops = await repShops(me.salespersonId);
  const owed = shops.reduce((s, x) => s + Math.max(0, x.balance), 0);

  return (
    <>
      <PageHeader
        title="My shops"
        subtitle={shops.length ? `${shops.length} shops · they owe ${fmtMoney(owed)}` : undefined}
        actions={
          <Link className="btn-primary" href="/rep/shops/new">
            <PlusIcon /> Add shop
          </Link>
        }
      />
      {shops.length === 0 ? (
        <div className="rounded-xl border bg-card shadow-xs">
          <EmptyState icon={StoreIcon} title="No shops yet." />
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shops.map((s) => {
            const left = s.creditLimit === null ? null : s.creditLimit - s.balance;
            const where = [s.territory, s.address].filter(Boolean).join(" · ");
            return (
              <li key={s.id} className={`flex flex-col rounded-xl border bg-card p-4 shadow-xs ${s.blocked ? "border-red-200 dark:border-red-500/30" : ""}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300" aria-hidden>
                      <StoreIcon className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate font-semibold text-foreground">{s.name}</h2>
                      <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                        <MapPinIcon className="size-3 shrink-0" aria-hidden />
                        <span className="truncate">{where || "No address"}</span>
                      </p>
                    </div>
                  </div>
                  {s.blocked && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 ring-1 ring-red-600/20 ring-inset dark:bg-red-500/10 dark:text-red-400">
                      <BanIcon className="size-3" aria-hidden /> Blocked
                    </span>
                  )}
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-2.5 text-xs">
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">Owes</dt>
                    <dd className={`truncate text-sm font-semibold tabular-nums ${s.overdue > 0 ? "text-red-700" : "text-foreground"}`}>{fmtMoney(s.balance)}</dd>
                    {s.overdue > 0 && <dd className="text-red-700">{fmtMoney(s.overdue)} overdue</dd>}
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">Credit left</dt>
                    <dd className={`truncate text-sm font-semibold tabular-nums ${left !== null && left < 0 ? "text-red-700" : "text-foreground"}`}>{left === null ? "No limit" : fmtMoney(left)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted-foreground">This month</dt>
                    <dd className="truncate text-sm font-semibold tabular-nums text-foreground">{fmtMoney(s.monthBooked)}</dd>
                    <dd className="text-muted-foreground">{s.lastOrder ? `Last order ${s.lastOrder}` : "No orders yet"}</dd>
                  </div>
                </dl>
                <div className="mt-3 flex gap-2">
                  {!s.blocked && (
                    <Link href={`/rep/orders/new?customer=${s.id}`} className="btn-primary h-11 flex-1">
                      <PlusIcon /> New order
                    </Link>
                  )}
                  {s.phone && (
                    <a href={`tel:${s.phone}`} className={`btn h-11 ${s.blocked ? "flex-1" : "px-4"}`}>
                      <PhoneIcon /> Call
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
