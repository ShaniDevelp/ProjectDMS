import { and, count, eq, ne } from "drizzle-orm";
import { CheckIcon, MessageCircleIcon } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { SignOutButton } from "@/components/SignOutButton";
import { Badge, Card, PageHeader } from "@/components/ui";
import { authDb, db } from "@/db";
import { users, warehouses } from "@/db/schema";
import { PLAN_LIMITS, paymentMethods, subscriptionOf } from "@/lib/billing";
import { PLANS } from "@/lib/landing-content";
import { requireAdmin } from "@/server/auth/dal";

export const metadata: Metadata = { title: "Subscription · Bayyan" };

const fmtDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default async function BillingPage() {
  await connection(); // payment details come from the environment
  const me = await requireAdmin();
  const sub = subscriptionOf({ trialEndsAt: me.trialEndsAt, paidUntil: me.paidUntil });
  const { methods, whatsapp } = paymentMethods();
  const waText = encodeURIComponent(`Hi, I have paid the Bayyan subscription for ${me.distributorName}. Receipt attached.`);

  const planName = me.plan === "trial" ? undefined : PLANS.find((p) => p.name.toLowerCase() === me.plan)?.name;
  const label = sub.status === "expired" ? "Ended" : planName ? `${planName} plan` : "Free trial";
  const limits = PLAN_LIMITS[me.plan];
  const [[{ n: logins }], [{ n: warehouseCount }]] = await Promise.all([
    authDb.select({ n: count() }).from(users).where(and(eq(users.distributorId, me.distributorId), ne(users.status, "disabled"))),
    db.select({ n: count() }).from(warehouses).where(eq(warehouses.active, true)),
  ]);
  const usage = [
    { name: "Logins", used: logins, max: limits.logins },
    { name: "Warehouses", used: warehouseCount, max: limits.warehouses },
  ];
  const tone = sub.status === "expired" ? "red" : sub.status === "trial" ? "blue" : "green";

  return (
    <div className="mx-auto max-w-5xl pt-6 md:pt-0">
      <PageHeader title="Subscription" actions={sub.status === "expired" ? <SignOutButton /> : undefined} />

      {sub.status === "expired" && (
        <div role="alert" className="mb-5 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm font-medium text-destructive">
          Your free trial has ended. Please subscribe to continue.
        </div>
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div>
            <div className="text-xs font-medium text-muted-foreground">{me.distributorName}</div>
            <div className="mt-1 flex items-center gap-2.5">
              <span className="text-xl font-semibold tracking-tight">{label}</span>
              <Badge tone={tone} label={sub.status === "expired" ? "Locked" : `${sub.daysLeft} days left`} />
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs font-medium text-muted-foreground">{sub.status === "expired" ? "Ended on" : sub.status === "trial" ? "Trial ends" : "Paid until"}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{fmtDate(sub.endsOn)}</div>
          </div>
        </div>
      </Card>

      <Card title={`Limits · ${planName ?? "Free trial"}`} className="mt-4">
        <div className="grid divide-y sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {usage.map((u) => {
            const over = u.max !== null && u.used > u.max;
            return (
              <div key={u.name} className="px-5 py-4">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-muted-foreground">{u.name}</span>
                  <span className={`font-semibold tabular-nums ${over ? "text-destructive" : ""}`}>
                    {u.used} {u.max === null ? "" : `of ${u.max}`}
                  </span>
                </div>
                <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className={`h-full rounded-full ${over ? "bg-destructive" : "bg-primary"}`} style={{ width: u.max === null ? "8%" : `${Math.min(100, (u.used / u.max) * 100)}%` }} />
                </div>
              </div>
            );
          })}
          <div className="px-5 py-4">
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-muted-foreground">Pharmacies</span>
              <span className="font-semibold">Unlimited</span>
            </div>
            <div className="mt-2.5 h-1.5 rounded-full bg-primary/20" />
          </div>
        </div>
      </Card>

      <h2 className="mt-8 mb-3 text-sm font-semibold">Plans</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {PLANS.map((p) => (
          <section key={p.name} className={`flex flex-col rounded-xl border p-5 shadow-xs ${p.name === planName && sub.status === "active" ? "border-emerald-500 bg-emerald-50/40 ring-1 ring-emerald-500/30" : p.featured && !planName ? "border-primary bg-primary/[0.03] ring-1 ring-primary/30" : "bg-card"}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">{p.name}</h3>
              {p.name === planName && sub.status === "active" ? (
                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-medium text-white">Your plan</span>
              ) : (
                p.featured && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground">Most chosen</span>
              )}
            </div>
            <div className="mt-3 flex items-baseline gap-1.5">
              {/^\d/.test(p.price) && <span className="text-sm text-muted-foreground">Rs</span>}
              <span className="text-3xl font-semibold tracking-tight tabular-nums">{p.price}</span>
              <span className="text-sm text-muted-foreground">{p.per}</span>
            </div>
            <ul className="mt-4 space-y-2 border-t pt-4 text-sm">
              {p.items.map((it) => (
                <li key={it} className="flex items-start gap-2">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  {it}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <h2 className="mt-8 mb-3 text-sm font-semibold">Pay with</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {methods.map((m) => (
          <Card key={m.key} title={m.label}>
            <dl className="divide-y text-sm">
              {m.rows.map((r) => (
                <div key={r.k} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <dt className="text-muted-foreground">{r.k}</dt>
                  <dd className="min-w-0 break-all text-right font-medium tabular-nums select-all">{r.v || "—"}</dd>
                </div>
              ))}
            </dl>
          </Card>
        ))}
      </div>

      {whatsapp && (
        <a href={`https://wa.me/${whatsapp}?text=${waText}`} target="_blank" rel="noreferrer" className="btn btn-primary mt-6">
          <MessageCircleIcon aria-hidden />
          Send receipt on WhatsApp
        </a>
      )}
    </div>
  );
}
