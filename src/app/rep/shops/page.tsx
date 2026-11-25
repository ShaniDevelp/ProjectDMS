import type { Metadata } from "next";
import Link from "next/link";
import { RepNotLinked } from "@/components/RepNotLinked";
import { Empty, PageHeader } from "@/components/ui";
import { fmtMoney } from "@/lib/docs-meta";
import { requireRep } from "@/server/auth/dal";
import { repShops } from "@/server/rep";

export const metadata: Metadata = { title: "My shops · DMS" };

export default async function RepShopsPage() {
  const me = await requireRep();
  if (!me.salespersonId) return <RepNotLinked />;
  const shops = await repShops(me.salespersonId);
  const owed = shops.reduce((s, x) => s + Math.max(0, x.balance), 0);

  return (
    <>
      <PageHeader title="My shops" subtitle={shops.length ? `${shops.length} shops · they owe ${fmtMoney(owed)}` : undefined} />
      {shops.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white">
          <Empty>No shops are assigned to you yet. Your administrator can assign them.</Empty>
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shops.map((s) => {
            const left = s.creditLimit === null ? null : s.creditLimit - s.balance;
            return (
              <li key={s.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate font-semibold text-slate-900">{s.name}</h2>
                    <p className="truncate text-xs text-slate-500">{[s.territory, s.address].filter(Boolean).join(" · ") || "No address"}</p>
                  </div>
                  {s.blocked && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Blocked</span>}
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Owes</dt>
                    <dd className={`text-sm font-semibold tabular-nums ${s.overdue > 0 ? "text-red-700" : "text-slate-900"}`}>{fmtMoney(s.balance)}</dd>
                    {s.overdue > 0 && <dd className="text-red-700">{fmtMoney(s.overdue)} overdue</dd>}
                  </div>
                  <div>
                    <dt className="text-slate-500">Credit left</dt>
                    <dd className={`text-sm font-semibold tabular-nums ${left !== null && left < 0 ? "text-red-700" : "text-slate-900"}`}>{left === null ? "No limit" : fmtMoney(left)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">This month</dt>
                    <dd className="text-sm font-semibold tabular-nums text-slate-900">{fmtMoney(s.monthBooked)}</dd>
                    <dd className="text-slate-400">{s.lastOrder ? `Last order ${s.lastOrder}` : "No orders yet"}</dd>
                  </div>
                </dl>
                <div className="mt-3 flex gap-2">
                  {!s.blocked && (
                    <Link href={`/rep/orders/new?customer=${s.id}`} className="btn-primary flex-1">
                      New order
                    </Link>
                  )}
                  {s.phone && (
                    <a href={`tel:${s.phone}`} className="btn">
                      Call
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
