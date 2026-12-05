import { BellOffIcon, SearchXIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { PeriodFilterBar } from "@/components/PeriodFilterBar";
import { periodParams, periodPresets, periodText, resolvePeriod } from "@/lib/period";
import { connection } from "next/server";
import { activityDetail, ActivityIcon, ActivitySentence } from "@/components/ActivityItem";
import { EmptyState, SearchInput } from "@/components/DmsListKit";
import { MarkAllReadButton } from "@/components/MarkAllReadButton";
import { Card, Chips, PageHeader, Pager, Summary, withParams } from "@/components/ui";
import { ACTIONS, activityTarget, AREAS, entityLabel, type Activity } from "@/lib/activity-meta";
import { DOC_KINDS, MASTER_KINDS } from "@/lib/docs-meta";
import { listActivity, SHOWS, type Show } from "@/server/activity";
import { addDays, today } from "@/server/util";

const BASE = "/notifications";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

/** Local calendar day of a timestamp, "2026-11-23". */
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA");
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit" });

function dayLabel(day: string, t: string) {
  if (day === t) return "Today";
  if (day === addDays(t, -1)) return "Yesterday";
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric" });
}

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  await connection();
  const sp = await searchParams;
  const t = today();
  const base = {
    q: one(sp.q),
    area: one(sp.area),
    action: one(sp.action),
    actor: one(sp.actor),
    show: one(sp.show) in SHOWS ? one(sp.show) : "",
  };
  // Opens on today. A link that already filters (e.g. ?show=unread) shows all time.
  const range = resolvePeriod(sp, t, true, Object.values(base).some(Boolean) ? "all" : "today");
  const f = { ...base, from: range.from, to: range.to };
  const data = await listActivity({ ...f, page: Number(one(sp.page)) || 1 });
  const cur = { ...base, ...periodParams(range) };
  const href = (patch: Record<string, string | number | null> = {}) => withParams(BASE, cur, { page: null, ...patch });
  const anyFilter = Object.values(base).some(Boolean) || range.period !== "all";
  const canReset = Object.values(base).some(Boolean) || range.period !== "today";
  const isToday = range.period === "today" && !f.show;
  const isWeek = range.period === "week" && !f.show;

  // Group the page into days.
  const days: { day: string; rows: Activity[] }[] = [];
  for (const a of data.rows) {
    const d = dayOf(a.at);
    if (days.at(-1)?.day !== d) days.push({ day: d, rows: [] });
    days.at(-1)!.rows.push(a);
  }

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Everything done in the system: what, by whom and when. Newest first."
        actions={data.stats.unread > 0 ? <MarkAllReadButton /> : null}
      />

      <PeriodFilterBar action={BASE} presets={periodPresets(t, true)} value={range} hidden={{ show: f.show }} resetHref={canReset ? BASE : null}>
        <SearchInput name="q" defaultValue={f.q} aria-label="Search" placeholder="Search doc no, shop, supplier, item…" />
        <select key={`a-${f.area}`} name="area" defaultValue={f.area} className="input" aria-label="About">
          <option value="">About everything</option>
          <optgroup label="Area">
            {Object.entries(AREAS).map(([k, a]) => (
              <option key={k} value={k}>
                {a.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Documents">
            {DOC_KINDS.map((k) => (
              <option key={k} value={k}>
                {entityLabel(k)}
              </option>
            ))}
          </optgroup>
          <optgroup label="Setup">
            {MASTER_KINDS.map((k) => (
              <option key={k} value={k}>
                {entityLabel(k).replace(/^./, (c) => c.toUpperCase())}s
              </option>
            ))}
          </optgroup>
        </select>
        <select key={`w-${f.action}`} name="action" defaultValue={f.action} className="input" aria-label="What happened">
          <option value="">Any action</option>
          {Object.entries(ACTIONS).map(([k, a]) => (
            <option key={k} value={k}>
              {a.label}
            </option>
          ))}
        </select>
        <select key={`b-${f.actor}`} name="actor" defaultValue={f.actor} className="input" aria-label="Done by">
          <option value="">Done by anyone</option>
          {data.actors.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </PeriodFilterBar>

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="Unread" value={data.stats.unread.toLocaleString("en-PK")} hint="Not opened yet" tone={data.stats.unread ? "amber" : undefined} href={href({ show: f.show === "unread" ? null : "unread" })} active={f.show === "unread"} />
        <Summary label="Today" value={data.stats.today.toLocaleString("en-PK")} hint="Actions since midnight" href={withParams(BASE, {}, { period: "today" })} active={isToday} />
        <Summary label="Last 7 days" value={data.stats.week.toLocaleString("en-PK")} hint="Actions this week" href={isWeek ? BASE : withParams(BASE, {}, { period: "week" })} active={isWeek} />
        <Summary
          label="Cancelled / deleted"
          value={data.stats.riskyWeek.toLocaleString("en-PK")}
          hint="Last 7 days, worth a look"
          tone={data.stats.riskyWeek ? "red" : undefined}
          href={f.show === "risky" ? href({ show: null }) : withParams(BASE, {}, { show: "risky", period: "week" })}
          active={f.show === "risky"}
        />
      </div>

      <Card>

        <Chips
          items={[
            { key: "all", label: "All", href: href({ show: null }), active: !f.show, count: data.counts.all },
            ...(Object.keys(SHOWS) as Show[]).map((k) => ({ key: k, label: SHOWS[k].label, href: href({ show: k }), active: f.show === k, count: data.counts[k] })),
          ]}
          right={data.total === 0 ? "Nothing to show" : `${data.total.toLocaleString("en-PK")} ${data.total === 1 ? "entry" : "entries"}`}
        />

        {data.counts.all === 0 && !anyFilter ? (
          <EmptyState icon={BellOffIcon} title="Nothing has happened yet.">
            Every save, submit, cancel, delete and setup change will be listed here with who did it.
          </EmptyState>
        ) : data.rows.length === 0 ? (
          <EmptyState icon={SearchXIcon} title={range.period === "all" ? "Nothing matches these filters." : `Nothing · ${periodText(range)}.`}>
            {range.period !== "all" ? (
              <Link className="btn mt-2" href={href({ period: "all", from: null, to: null })}>
                See all time
              </Link>
            ) : (
              <Link className="btn mt-2" href={BASE}>
                <XIcon /> Clear filters
              </Link>
            )}
          </EmptyState>
        ) : (
          days.map((g) => (
            <section key={g.day}>
              <h2 className="sticky top-0 z-10 border-b bg-muted/90 px-4 py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur md:top-14">
                {dayLabel(g.day, t)}
                <span className="ml-2 font-normal tracking-normal text-muted-foreground/70 normal-case">{g.rows.length}</span>
              </h2>
              <ul className="divide-y">
                {g.rows.map((a) => {
                  const target = activityTarget(a);
                  const detail = activityDetail(a);
                  const body = (
                    <>
                      <ActivityIcon action={a.action} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-muted-foreground">
                          <ActivitySentence a={a} />
                        </span>
                        {detail && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{detail}</span>}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                        <span className="tabular-nums">{timeOf(a.at)}</span>
                        <span className={`h-2 w-2 rounded-full ${a.read ? "bg-transparent" : "bg-sky-500"}`} aria-label={a.read ? undefined : "Unread"} />
                      </span>
                    </>
                  );
                  const cls = `flex items-center gap-3 px-4 py-3 transition-colors ${a.read ? "" : "bg-sky-50/50 dark:bg-sky-500/5"}`;
                  return (
                    <li key={a.id}>
                      {target ? (
                        <a href={`/notifications/open/${a.id}`} className={`${cls} hover:bg-muted/50`} title="Open">
                          {body}
                        </a>
                      ) : (
                        <div className={cls} title="This record was deleted">
                          {body}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}

        <Pager page={data.page} pages={data.pages} href={(p) => href({ page: p })} total={data.total} size={data.size} />
      </Card>
    </>
  );
}
