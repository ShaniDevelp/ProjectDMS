import { asc, desc, eq, sql } from "drizzle-orm";
import type { Metadata } from "next";
import { connection } from "next/server";
import { AdminResetLinks, type BusinessAdmin } from "@/components/AdminResetLinks";
import { PaymentEditor } from "@/components/PaymentEditor";
import { TrialEditor } from "@/components/TrialEditor";
import { Badge, Card, PageHeader, Stat } from "@/components/ui";
import { authDb } from "@/db";
import { distributors, subscriptionPayments, users } from "@/db/schema";
import { PLAN_LABEL, subscriptionOf } from "@/lib/billing";
import { requireSuperAdmin } from "@/server/auth/super";

export const metadata: Metadata = { title: "All businesses · Bayyan" };

const fmtDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default async function SuperPage() {
  await connection();
  await requireSuperAdmin();

  const rows = await authDb
    .select({
      id: distributors.id,
      name: distributors.name,
      active: distributors.active,
      plan: distributors.plan,
      trialEndsAt: distributors.trialEndsAt,
      paidUntil: distributors.paidUntil,
      createdAt: distributors.createdAt,
      logins: sql<number>`count(${users.id}) filter (where ${users.status} <> 'disabled')::int`,
      lastLogin: sql<Date | null>`max(${users.lastLoginAt})`,
    })
    .from(distributors)
    .leftJoin(users, eq(users.distributorId, distributors.id))
    .groupBy(distributors.id)
    .orderBy(desc(distributors.createdAt));

  const payments = await authDb
    .select({
      id: subscriptionPayments.id,
      business: distributors.name,
      plan: subscriptionPayments.plan,
      months: subscriptionPayments.months,
      amount: subscriptionPayments.amount,
      paidUntil: subscriptionPayments.paidUntil,
      by: users.name,
      at: subscriptionPayments.createdAt,
    })
    .from(subscriptionPayments)
    .innerJoin(distributors, eq(distributors.id, subscriptionPayments.distributorId))
    .leftJoin(users, eq(users.id, subscriptionPayments.recordedBy))
    .orderBy(desc(subscriptionPayments.createdAt))
    .limit(100);

  const adminRows = await authDb
    .select({ id: users.id, distributorId: users.distributorId, name: users.name, email: users.email, phone: users.phone, status: users.status })
    .from(users)
    .where(sql`${users.role} = 'admin' or 'admin' = any(${users.roles})`)
    .orderBy(asc(users.id));
  const adminsOf = new Map<number, BusinessAdmin[]>();
  for (const a of adminRows) {
    const l = adminsOf.get(a.distributorId) ?? [];
    l.push({ id: a.id, name: a.name, login: a.email ?? a.phone, disabled: a.status === "disabled" });
    adminsOf.set(a.distributorId, l);
  }

  const list = rows.map((r) => ({ ...r, sub: subscriptionOf({ trialEndsAt: r.trialEndsAt, paidUntil: r.paidUntil }) }));
  const n = (s: "trial" | "active" | "expired") => list.filter((r) => r.sub.status === s).length;

  return (
    <div>
      <PageHeader title="All businesses" />
      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        <Stat label="Businesses" value={list.length} />
        <Stat label="On free trial" value={n("trial")} />
        <Stat label="Paying" value={n("active")} />
        <Stat label="Locked" value={n("expired")} />
      </div>
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs font-medium text-muted-foreground">
                <th className="px-4 py-2.5">Business</th>
                <th className="px-4 py-2.5">Admins</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Plan</th>
                <th className="px-4 py-2.5">Ends</th>
                <th className="px-4 py-2.5">Trial ends</th>
                <th className="px-4 py-2.5">Payment</th>
                <th className="px-4 py-2.5 text-right">Logins</th>
                <th className="px-4 py-2.5">Signed up</th>
                <th className="px-4 py-2.5">Last login</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.map((r) => {
                const planName = PLAN_LABEL[r.plan];
                return (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-medium">
                      {r.name}
                      <span className="ml-2 text-xs font-normal text-muted-foreground">#{r.id}</span>
                    </td>
                    <td className="min-w-56 px-4 py-2.5">
                      <AdminResetLinks admins={adminsOf.get(r.id) ?? []} />
                    </td>
                    <td className="px-4 py-2.5">
                      {!r.active ? <Badge tone="gray" label="Disabled" /> : r.sub.status === "expired" ? <Badge tone="red" label="Locked" /> : <Badge tone={r.sub.status === "trial" ? "blue" : "green"} label={`${r.sub.daysLeft} days left`} />}
                    </td>
                    <td className="px-4 py-2.5">{planName}</td>
                    <td className="px-4 py-2.5 tabular-nums">{fmtDate(r.sub.endsOn)}</td>
                    <td className="px-4 py-2.5">
                      <TrialEditor id={r.id} current={r.trialEndsAt.toISOString().slice(0, 10)} />
                    </td>
                    <td className="px-4 py-2.5">
                      <PaymentEditor id={r.id} active={r.active} plan={r.plan} />
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{r.logins}</td>
                    <td className="px-4 py-2.5 tabular-nums">{r.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</td>
                    <td className="px-4 py-2.5 tabular-nums">{r.lastLogin ? new Date(r.lastLogin).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    
      <h2 className="mt-8 mb-3 text-sm font-semibold">Payments</h2>
      <Card>
        {payments.length === 0 ? (
          <div className="px-4 py-6 text-sm text-muted-foreground">No payments recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs font-medium text-muted-foreground">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Business</th>
                  <th className="px-4 py-2.5">Plan</th>
                  <th className="px-4 py-2.5">Months</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5">Paid until</th>
                  <th className="px-4 py-2.5">Recorded by</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {payments.map((x) => (
                  <tr key={x.id}>
                    <td className="px-4 py-2.5 tabular-nums">{x.at.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td>
                    <td className="px-4 py-2.5 font-medium">{x.business}</td>
                    <td className="px-4 py-2.5 capitalize">{x.plan}</td>
                    <td className="px-4 py-2.5 tabular-nums">{x.months}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{x.amount ? `Rs ${Number(x.amount).toLocaleString("en-US")}` : "—"}</td>
                    <td className="px-4 py-2.5 tabular-nums">{fmtDate(x.paidUntil)}</td>
                    <td className="px-4 py-2.5">{x.by ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
