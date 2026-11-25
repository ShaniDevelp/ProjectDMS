"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { assignDeliveriesAction, markInvoiceDeliveredAction, unassignDeliveryAction } from "@/app/delivery-actions";
import { timeAgo } from "@/lib/activity-meta";
import { DELIVERY_LABEL, DELIVERY_TONE, isOpenDelivery, MAN_STATE } from "@/lib/delivery-meta";
import { docHref, fmtMoney } from "@/lib/docs-meta";
import type { AdminDeliveryData } from "@/server/delivery";
import { Modal } from "./Modal";
import { Badge } from "./ui";

const POLL_MS = 8000;

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit" }) : "—");

/** The admin's live delivery board: who is on the road, every stop's status, and orders waiting to be handed out. */
export function DeliveryBoard({ initial }: { initial: AdminDeliveryData }) {
  const [data, setData] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [offline, setOffline] = useState(false);
  const [man, setMan] = useState<number | null>(null);
  /** Ticked invoices (ids). */
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [deliveredId, setDeliveredId] = useState<number | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [toMan, setToMan] = useState("");
  const [from, setFrom] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [backId, setBackId] = useState<number | null>(null);
  const [pending, start] = useTransition();

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/deliveries/live", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as AdminDeliveryData);
      setOffline(false);
    } catch {
      setOffline(true);
    }
    setNow(Date.now());
  }, []);

  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && void refresh();
    const id = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  // An order that was handed out (by someone else) disappears from the pick-list.
  const readyIds = useMemo(() => new Set(data.readyInvoices.map((o) => o.id)), [data.readyInvoices]);
  const chosen = [...picked].filter((id) => readyIds.has(id));
  const waiting = data.readyInvoices.length;

  const rows = data.rows.filter((r) => (man === null || r.manId === man) && (!statusFilter || r.status === statusFilter));
  const open = data.rows.filter((r) => isOpenDelivery(r.status));
  const finished = data.rows.filter((r) => !isOpenDelivery(r.status));
  const onRoute = data.men.filter((m) => m.state === "on_route").length;
  const collected = finished.reduce((s, r) => s + r.collected, 0);
  const sorted = [...rows].sort((a, b) => Number(isOpenDelivery(b.status)) - Number(isOpenDelivery(a.status)) || a.man.localeCompare(b.man) || a.id - b.id);

  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const assign = () =>
    start(async () => {
      setError(null);
      const res = await assignDeliveriesAction({ invoiceIds: chosen, userId: toMan, warehouseId: from || null });
      if (!res.ok) return setError(res.error);
      setAssigning(false);
      setPicked(new Set());
      setFrom("");
      await refresh();
    });

  const markDelivered = (id: number) =>
    start(async () => {
      setError(null);
      const res = await markInvoiceDeliveredAction(id);
      setDeliveredId(null);
      if (!res.ok) return setError(res.error);
      await refresh();
    });

  const takeBack = (id: number) =>
    start(async () => {
      setError(null);
      const res = await unassignDeliveryAction(id);
      setBackId(null);
      if (!res.ok) return setError(res.error);
      await refresh();
    });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${offline ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
          <span className={`h-2 w-2 rounded-full ${offline ? "bg-red-500" : "animate-pulse bg-emerald-500"}`} />
          {offline ? "Connection lost. Retrying…" : `Live · updated ${clock(data.at)}`}
        </span>
        <button type="button" className="btn px-2 py-1" onClick={() => void refresh()}>
          Refresh now
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Delivery men on route" value={`${onRoute} of ${data.men.length}`} />
        <Tile label="Stops still to deliver" value={String(open.length)} sub={`${open.filter((r) => r.status === "out").length} out now`} />
        <Tile label="Finished today" value={String(finished.length)} sub={`${finished.filter((r) => r.status === "delivered").length} fully delivered`} />
        <Tile label="Collected today" value={fmtMoney(collected)} tone="green" />
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-800">Delivery men</h2>
        {data.men.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
            No delivery men yet.{" "}
            <Link className="text-sky-700 underline" href="/team">
              Add one in Team &amp; logins
            </Link>{" "}
            (role: Delivery man) and they get a link to set their password.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.men.map((m) => {
              const total = m.toGo + m.done;
              const s = MAN_STATE[m.state];
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMan(man === m.id ? null : m.id)}
                  aria-pressed={man === m.id}
                  className={`rounded-xl border bg-white p-4 text-left transition hover:border-sky-300 ${man === m.id ? "border-sky-500 ring-2 ring-sky-500/20" : "border-slate-200"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-slate-900">{m.name}</span>
                    <Badge label={s.label} tone={s.tone} />
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: total ? `${(m.done / total) * 100}%` : "0%" }} />
                  </div>
                  <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-slate-500">
                    <span>
                      {m.done} of {total} done · {m.toGo} to go
                    </span>
                    <span className="font-medium text-emerald-700">{fmtMoney(m.collected)} collected</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-400">{m.lastAt ? `Last activity ${timeAgo(m.lastAt, now)}` : "No activity today"}</div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-slate-800">Stops {man !== null && <span className="font-normal text-slate-500">· {data.men.find((m) => m.id === man)?.name}</span>}</h2>
          <div className="flex items-center gap-3">
            {man !== null && (
              <button type="button" className="text-xs text-sky-700 hover:underline" onClick={() => setMan(null)}>
                Show everyone
              </button>
            )}
            <label className="flex items-center gap-1.5 text-xs text-slate-500">
              Status
              <select className="input w-auto py-1 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All ({data.rows.length})</option>
                {(["assigned", "out", "delivered", "partial", "failed"] as const).map((k) => (
                  <option key={k} value={k}>
                    {DELIVERY_LABEL[k]} ({data.rows.filter((r) => r.status === k).length})
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {sorted.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-slate-400">{statusFilter || man !== null ? "No stops match." : "No stops yet today."}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Delivery man</th>
                  <th>Shop</th>
                  <th>Status</th>
                  <th className="num">Value</th>
                  <th className="num">Billed</th>
                  <th className="num">Received</th>
                  <th>Time</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-slate-50">
                    <td className="whitespace-nowrap font-medium">{r.man}</td>
                    <td>
                      <div className="font-medium text-slate-900">{r.customer}</div>
                      <div className="text-xs text-slate-500">
                        <span className="mr-1 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-medium uppercase text-slate-500">{r.kind === "invoice" ? "Invoice" : "Order"}</span>
                        {r.soNo && r.soId && (
                          <Link className="hover:text-sky-700 hover:underline" href={docHref("sales_order", r.soId)}>
                            {r.soNo}
                          </Link>
                        )}
                        {r.invoiceNo && r.invoiceId && (
                          <>
                            {r.soNo ? " · " : ""}
                            <Link className="hover:text-sky-700 hover:underline" href={docHref("sales_invoice", r.invoiceId)}>
                              {r.invoiceNo}
                            </Link>
                          </>
                        )}
                      </div>
                      {r.note && <div className="mt-0.5 max-w-xs text-xs text-amber-700">{r.note}</div>}
                    </td>
                    <td>
                      <Badge label={DELIVERY_LABEL[r.status]} tone={DELIVERY_TONE[r.status]} />
                    </td>
                    <td className="num whitespace-nowrap">{fmtMoney(r.planned)}</td>
                    <td className="num whitespace-nowrap">{r.invoiceId ? fmtMoney(r.billed) : "—"}</td>
                    <td className={`num whitespace-nowrap font-medium ${r.collected > 0 ? "text-emerald-700" : "text-slate-400"}`}>
                      {r.invoiceId ? fmtMoney(r.collected) : "—"}
                      {r.toReceive > 0 && <div className="text-xs font-normal text-sky-700">not received yet</div>}
                      {r.payMethod && r.collected > 0 && <div className="text-xs font-normal text-slate-400">{r.payMethod}</div>}
                    </td>
                    <td className="whitespace-nowrap text-xs text-slate-500">
                      <div>Given {hm(r.assignedAt)}</div>
                      {r.startedAt && <div>Left {hm(r.startedAt)}</div>}
                      {r.completedAt && <div>Done {hm(r.completedAt)}</div>}
                    </td>
                    <td className="w-0 whitespace-nowrap text-right">
                      {r.invoiceId && (r.status === "delivered" || r.status === "partial") && r.toReceive > 0 && (
                        <Link
                          href={`${docHref("receipt")}/new?from=${r.invoiceId}`}
                          className="mr-2 inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700 hover:bg-sky-100"
                        >
                          Receive payment →
                        </Link>
                      )}
                      {isOpenDelivery(r.status) &&
                        (backId === r.id ? (
                          <span className="inline-flex items-center gap-1 text-xs">
                            Take back?
                            <button type="button" className="btn-danger px-2 py-0.5" disabled={pending} onClick={() => takeBack(r.id)}>
                              Yes
                            </button>
                            <button type="button" className="btn px-2 py-0.5" onClick={() => setBackId(null)}>
                              No
                            </button>
                          </span>
                        ) : (
                          <button type="button" className="text-xs text-slate-500 hover:text-red-700 hover:underline" onClick={() => setBackId(r.id)}>
                            Take back
                          </button>
                        ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">Ready to hand out ({waiting})</h2>
            <p className="text-xs text-slate-500">Invoices made but not delivered yet. Tick the ones for one delivery man, or use “Assign to delivery man” in Sales Invoices.</p>
          </div>
          <button
            type="button"
            className="btn-primary"
            disabled={!chosen.length || !data.deliveryMen.length}
            onClick={() => {
              setError(null);
              setToMan(data.deliveryMen.length === 1 ? String(data.deliveryMen[0].id) : "");
              setAssigning(true);
            }}
          >
            Assign {chosen.length ? `${chosen.length} selected` : "selected"}…
          </button>
        </div>
        {waiting === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-slate-400">Nothing waiting. New invoices show up here until they are delivered.</div>
        ) : (
          <>
            {data.readyInvoices.length > 0 && (
              <>
                <div className="border-b border-slate-100 bg-slate-50 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Invoiced · goods not delivered yet ({data.readyInvoices.length})</div>
                <ul className="divide-y divide-slate-100">
                  {data.readyInvoices.map((o) => (
                    <li key={o.id} className="flex items-center hover:bg-slate-50">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-2.5">
                        <input type="checkbox" className="h-4 w-4" checked={picked.has(o.id)} onChange={() => toggle(o.id)} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-slate-900">{o.customer}</div>
                          <div className="truncate text-xs text-slate-500">
                            {[o.no, o.orderNo && `order ${o.orderNo}`, o.territory, o.address].filter(Boolean).join(" · ")}
                            {o.salesperson ? ` · booked by ${o.salesperson}` : ""}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-sm font-medium tabular-nums">{fmtMoney(o.amount)}</div>
                          <div className={`text-xs ${o.open > 0 ? "text-amber-700" : "text-emerald-700"}`}>{o.open > 0 ? `${fmtMoney(o.open)} unpaid` : "Paid"}</div>
                        </div>
                      </label>
                      <div className="w-28 shrink-0 pr-4 text-right">
                        {deliveredId === o.id ? (
                          <span className="inline-flex items-center gap-1 text-xs">
                            <button type="button" className="btn-primary px-2 py-0.5" disabled={pending} onClick={() => markDelivered(o.id)}>
                              Yes
                            </button>
                            <button type="button" className="btn px-2 py-0.5" onClick={() => setDeliveredId(null)}>
                              No
                            </button>
                          </span>
                        ) : (
                          <button type="button" title="Counter sale or pick-up: no delivery man needed" className="text-xs text-slate-500 hover:text-sky-700 hover:underline" onClick={() => setDeliveredId(o.id)}>
                            Mark delivered
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>

      <Modal open={assigning} title={`Assign ${chosen.length} item${chosen.length === 1 ? "" : "s"}`} subtitle="They appear on the delivery man's phone straight away." onClose={() => setAssigning(false)}>
        <div className="space-y-3">
          <label className="block">
            <span className="label">Delivery man *</span>
            <select className="input" value={toMan} onChange={(e) => setToMan(e.target.value)}>
              <option value="">Select…</option>
              {data.deliveryMen.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Bring returned goods to</span>
            <select className="input" value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Each invoice&apos;s own warehouse</option>
              {data.warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.kind === "van" ? "van" : "warehouse"})
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-slate-500">Goods he brings back go here. Pick his van if you loaded it.</span>
          </label>
          {error && <p className="text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn" onClick={() => setAssigning(false)}>
              Cancel
            </button>
            <button type="button" className="btn-primary" disabled={pending || !toMan} onClick={assign}>
              {pending ? "Assigning…" : "Assign"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "green" }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <div className="truncate text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1 whitespace-nowrap text-2xl font-semibold tabular-nums ${tone === "green" ? "text-emerald-700" : "text-slate-900"}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}
