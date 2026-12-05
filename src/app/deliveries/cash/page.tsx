import { AlarmClockIcon, BanknoteIcon, CircleCheckIcon, HandCoinsIcon, InfoIcon, UserIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { EmptyState, NextActionLink } from "@/components/DmsListKit";
import { Badge, CustomerLink, PageHeader, Summary } from "@/components/ui";
import { docHref, fmtMoney } from "@/lib/docs-meta";
import { cn } from "@/lib/utils";
import { requireAdmin } from "@/server/auth/dal";
import { PeriodFilterBar } from "@/components/PeriodFilterBar";
import { periodPresets, periodText, resolvePeriod } from "@/lib/period";
import { cashCheck, raiseCashAlerts } from "@/server/cash-check";
import { today } from "@/server/util";

export const metadata: Metadata = { title: "Cash check · Bayyan" };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const age = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.floor(h)} h` : `${Math.floor(h / 24)} days`);
const METHOD: Record<string, string> = { cash: "Cash", bank: "Bank", cheque: "Cheque" };

export default async function CashCheckPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const admin = await requireAdmin();
  await connection();
  const sp = await searchParams;
  const t = today();
  // Old links used ?range=7d / 30d.
  const legacy = { "7d": "week", "30d": "month", yesterday: "yesterday" }[one(sp.range)];
  const range = resolvePeriod(legacy && !sp.period ? { period: legacy } : sp, t, true);
  await raiseCashAlerts(admin.distributorId);
  const data = await cashCheck(admin.distributorId, { from: range.from, to: range.to });
  const label = range.period === "today" || range.period === "yesterday" ? range.period : range.period === "all" ? "all time" : periodText(range);

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <HandCoinsIcon className="size-6 text-sky-600" /> Cash check
          </span>
        }
        subtitle="Money your delivery men took at shops, and whether it has reached the office."
        actions={
          <Link href="/deliveries" className="btn">
            Deliveries board
          </Link>
        }
      />

      <PeriodFilterBar action="/deliveries/cash" presets={periodPresets(t, true)} value={range} resetHref={range.period !== "today" ? "/deliveries/cash" : null} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label={`Collected · ${label}`} value={fmtMoney(data.totals.collected)} hint="Taken at shops" />
        <Summary label={`Handed in · ${label}`} value={fmtMoney(data.totals.received)} hint="Booked as received" tone="green" />
        <Summary label="Still with delivery men" value={fmtMoney(data.totals.pending)} hint="Any day, not received yet" tone={data.totals.pending ? "amber" : "green"} />
        <Summary
          label="Late"
          value={fmtMoney(data.totals.lateAmount)}
          hint={data.totals.late ? `${data.totals.late} stop${data.totals.late === 1 ? "" : "s"} over ${data.graceHours} h` : `Nothing over ${data.graceHours} h`}
          tone={data.totals.late ? "red" : "green"}
        />
      </div>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="flex gap-2 px-3 py-2.5 text-xs text-muted-foreground">
          <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Cash should reach the office within {data.graceHours} hours of the delivery. After that it shows as <b className="text-red-700">late</b> and you get a
            notification. Press <b>Receive</b> to book the money; the receipt opens with the delivery man already filled in.
          </span>
        </div>
      </section>

      {data.men.length === 0 ? (
        <section className="rounded-xl border bg-card shadow-xs">
          <EmptyState icon={CircleCheckIcon} title="All cash is handed in" tone="good">
            No delivery man is holding money, and nothing was collected {label}.
          </EmptyState>
        </section>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {data.men.map((m) => (
            <section key={m.id} className={cn("overflow-hidden rounded-xl border bg-card shadow-xs", m.late > 0 && "border-red-200 ring-1 ring-red-100")}>
              <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className={cn("flex size-9 items-center justify-center rounded-full", m.late ? "bg-red-50 text-red-600" : "bg-sky-50 text-sky-700")}>
                    <UserIcon className="size-4" />
                  </span>
                  <div>
                    <div className="font-semibold">{m.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {m.pending > 0 ? `Oldest money with him: ${age(m.oldestHours ?? 0)}` : "Nothing pending"}
                    </div>
                  </div>
                </div>
                {m.late > 0 ? <Badge label={`${m.late} late`} tone="red" /> : m.pending > 0 ? <Badge label="Pending" tone="amber" /> : <Badge label="All handed in" tone="green" />}
              </header>

              <dl className="grid grid-cols-3 divide-x border-b text-center">
                <div className="px-2 py-3">
                  <dt className="text-[11px] text-muted-foreground uppercase">Collected</dt>
                  <dd className="font-semibold tabular-nums">{fmtMoney(m.collected)}</dd>
                </div>
                <div className="px-2 py-3">
                  <dt className="text-[11px] text-muted-foreground uppercase">Handed in</dt>
                  <dd className="font-semibold text-emerald-700 tabular-nums">{fmtMoney(m.received)}</dd>
                </div>
                <div className="px-2 py-3">
                  <dt className="text-[11px] text-muted-foreground uppercase">With him</dt>
                  <dd className={cn("font-semibold tabular-nums", m.pending > 0 ? (m.late ? "text-red-700" : "text-amber-700") : "text-muted-foreground")}>{fmtMoney(m.pending)}</dd>
                </div>
              </dl>

              {m.stops.length === 0 ? (
                <p className="flex items-center gap-2 px-4 py-4 text-sm text-emerald-700">
                  <CircleCheckIcon className="size-4" /> Everything he collected {label} is booked.
                </p>
              ) : (
                <ul className="divide-y">
                  {m.stops.map((s) => (
                    <li key={s.deliveryId} className={cn("flex flex-wrap items-center gap-3 px-4 py-3", s.late && "bg-red-50/40")}>
                      <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", s.late ? "bg-red-100 text-red-600" : "bg-amber-50 text-amber-700")}>
                        {s.late ? <AlarmClockIcon className="size-4" /> : <BanknoteIcon className="size-4" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">
                          <CustomerLink id={s.customerId} name={s.customer} />
                        </div>
                        <div className="text-xs text-muted-foreground">
                          <Link href={docHref("sales_invoice", s.invoiceId)} className="hover:underline">
                            {s.invoiceNo}
                          </Link>{" "}
                          · {s.payMethod ? (METHOD[s.payMethod] ?? s.payMethod) : "Cash"} · {age(s.hours)} ago
                          {s.pending < s.collected && ` · ${fmtMoney(s.collected - s.pending)} already in`}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className={cn("font-semibold tabular-nums", s.late ? "text-red-700" : "text-foreground")}>{fmtMoney(s.pending)}</div>
                        {s.late && <div className="text-[11px] font-medium text-red-700">Late</div>}
                      </div>
                      <NextActionLink href={`${docHref("receipt")}/new?from=${s.invoiceId}`} icon={HandCoinsIcon}>
                        Receive
                      </NextActionLink>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
