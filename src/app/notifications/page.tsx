import Link from "next/link";
import { connection } from "next/server";
import { activityDetail, ActivityIcon, ActivitySentence } from "@/components/ActivityItem";
import { MarkAllReadButton } from "@/components/MarkAllReadButton";
import { Card, Chips, Empty, PageHeader, Pager, Summary, withParams } from "@/components/ui";
import { ACTIONS, activityTarget, AREAS, entityLabel, type Activity } from "@/lib/activity-meta";
import { DOC_KINDS, MASTER_KINDS } from "@/lib/docs-meta";
import { listActivity, SHOWS, type Show } from "@/server/activity";
import { addDays, today } from "@/server/util";

const BASE = "/notifications";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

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
  const f = {
    q: one(sp.q),
    area: one(sp.area),
    action: one(sp.action),
    actor: one(sp.actor),
    from: isDate(one(sp.from)) ? one(sp.from) : "",
    to: isDate(one(sp.to)) ? one(sp.to) : "",
    show: one(sp.show) in SHOWS ? one(sp.show) : "",
  };
  const data = await listActivity({ ...f, page: Number(one(sp.page)) || 1 });
  const href = (patch: Record<string, string | number | null> = {}) => withParams(BASE, f, { page: null, ...patch });
  const anyFilter = Object.values(f).some(Boolean);
  const weekAgo = addDays(t, -6);
  const isToday = f.from === t && f.to === t && !f.show;
  const isWeek = f.from === weekAgo && f.to === t && !f.show;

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

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="Unread" value={data.stats.unread.toLocaleString("en-PK")} hint="Not opened yet" tone={data.stats.unread ? "amber" : undefined} href={href({ show: f.show === "unread" ? null : "unread" })} active={f.show === "unread"} />
        <Summary label="Today" value={data.stats.today.toLocaleString("en-PK")} hint="Actions since midnight" href={isToday ? BASE : withParams(BASE, {}, { from: t, to: t })} active={isToday} />
        <Summary label="Last 7 days" value={data.stats.week.toLocaleString("en-PK")} hint="Actions this week" href={isWeek ? BASE : withParams(BASE, {}, { from: weekAgo, to: t })} active={isWeek} />
        <Summary
          label="Cancelled / deleted"
          value={data.stats.riskyWeek.toLocaleString("en-PK")}
          hint="Last 7 days, worth a look"
          tone={data.stats.riskyWeek ? "red" : undefined}
          href={f.show === "risky" ? href({ show: null }) : withParams(BASE, {}, { show: "risky", from: weekAgo, to: t })}
          active={f.show === "risky"}
        />
      </div>

      <Card>
        <form method="get" action={BASE} className="grid gap-3 border-b border-slate-200 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[minmax(220px,2fr)_repeat(5,minmax(130px,1fr))_auto]">
          {f.show && <input type="hidden" name="show" value={f.show} />}
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Search</span>
            <input type="search" name="q" defaultValue={f.q} placeholder="Doc no, shop, supplier, item, file…" className="input py-1.5" />
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">About</span>
            <select name="area" defaultValue={f.area} className="input py-1.5">
              <option value="">Everything</option>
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
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">What happened</span>
            <select name="action" defaultValue={f.action} className="input py-1.5">
              <option value="">Any action</option>
              {Object.entries(ACTIONS).map(([k, a]) => (
                <option key={k} value={k}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">Done by</span>
            <select name="actor" defaultValue={f.actor} className="input py-1.5">
              <option value="">Anyone</option>
              {data.actors.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">From</span>
            <input type="date" name="from" defaultValue={f.from} className="input py-1.5" />
          </label>
          <label className="grid gap-1">
            <span className="text-xs text-slate-500">To</span>
            <input type="date" name="to" defaultValue={f.to} className="input py-1.5" />
          </label>
          <div className="flex items-end gap-2">
            <button className="btn" type="submit">
              Apply
            </button>
            {anyFilter && (
              <Link className="pb-2 text-sky-700 hover:underline" href={BASE}>
                Clear
              </Link>
            )}
          </div>
        </form>

        <Chips
          items={[
            { key: "all", label: "All", href: href({ show: null }), active: !f.show, count: data.counts.all },
            ...(Object.keys(SHOWS) as Show[]).map((k) => ({ key: k, label: SHOWS[k].label, href: href({ show: k }), active: f.show === k, count: data.counts[k] })),
          ]}
          right={data.total === 0 ? "Nothing to show" : `${data.total.toLocaleString("en-PK")} ${data.total === 1 ? "entry" : "entries"}`}
        />

        {data.counts.all === 0 && !anyFilter ? (
          <Empty>
            Nothing has happened yet.
            <div className="mt-1 text-xs text-slate-400">Every save, submit, cancel, delete and setup change will be listed here with who did it.</div>
          </Empty>
        ) : data.rows.length === 0 ? (
          <Empty>
            Nothing matches these filters.{" "}
            <Link className="text-sky-700 hover:underline" href={BASE}>
              Clear filters
            </Link>
          </Empty>
        ) : (
          days.map((g) => (
            <section key={g.day}>
              <h2 className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50/95 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 md:top-14">
                {dayLabel(g.day, t)}
                <span className="ml-2 font-normal normal-case tracking-normal text-slate-400">{g.rows.length}</span>
              </h2>
              <ul className="divide-y divide-slate-100">
                {g.rows.map((a) => {
                  const target = activityTarget(a);
                  const detail = activityDetail(a);
                  const body = (
                    <>
                      <ActivityIcon action={a.action} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-slate-600">
                          <ActivitySentence a={a} />
                        </span>
                        {detail && <span className="block truncate text-xs text-slate-500">{detail}</span>}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-slate-400">
                        <span className="tabular-nums">{timeOf(a.at)}</span>
                        <span className={`h-2 w-2 rounded-full ${a.read ? "bg-transparent" : "bg-sky-500"}`} aria-label={a.read ? undefined : "Unread"} />
                      </span>
                    </>
                  );
                  const cls = `flex items-center gap-3 px-4 py-3 ${a.read ? "" : "bg-sky-50/40"}`;
                  return (
                    <li key={a.id}>
                      {target ? (
                        <a href={`/notifications/open/${a.id}`} className={`${cls} hover:bg-slate-50`} title="Open">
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
