"use client";

import { CircleAlertIcon, EllipsisIcon, HandCoinsIcon, Loader2Icon, PackageCheckIcon, RefreshCwIcon, TruckIcon, Undo2Icon, UserPlusIcon, WifiOffIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { assignDeliveriesAction, markInvoiceDeliveredAction, unassignDeliveryAction } from "@/app/delivery-actions";
import { timeAgo } from "@/lib/activity-meta";
import { DELIVERY_LABEL, DELIVERY_TONE, isOpenDelivery, MAN_STATE, SHORT_REASONS } from "@/lib/delivery-meta";
import { docHref, fmtMoney } from "@/lib/docs-meta";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { AdminDeliveryData } from "@/server/delivery";
import { ConfirmDialog } from "./ConfirmDialog";
import { Modal } from "./Modal";
import { Badge } from "./ui";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";

const POLL_MS = 8000;

type Stop = AdminDeliveryData["rows"][number];

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit" }) : "—");

const canReceive = (r: Stop) => !!r.invoiceId && (r.status === "delivered" || r.status === "partial") && r.toReceive > 0;
const receiveHref = (r: Stop) => `${docHref("receipt")}/new?from=${r.invoiceId}`;

/** The admin's live delivery board: who is on the road, every stop's status, and orders waiting to be handed out. */
export function DeliveryBoard({ initial }: { initial: AdminDeliveryData }) {
  const [data, setData] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [offline, setOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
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

  const fail = (msg: string) => {
    setError(msg);
    toast.error(msg);
  };

  const assign = () =>
    start(async () => {
      setError(null);
      const count = chosen.length;
      const name = data.deliveryMen.find((m) => String(m.id) === toMan)?.name;
      const res = await assignDeliveriesAction({ invoiceIds: chosen, userId: toMan, warehouseId: from || null });
      if (!res.ok) return fail(res.error);
      toast.success(`${count === 1 ? "Delivery" : `${count} deliveries`} assigned${name ? ` to ${name}` : ""}`);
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
      if (!res.ok) return fail(res.error);
      toast.success("Marked as delivered");
      await refresh();
    });

  const takeBack = (id: number) =>
    start(async () => {
      setError(null);
      const who = data.rows.find((r) => r.id === id)?.man;
      const res = await unassignDeliveryAction(id);
      setBackId(null);
      if (!res.ok) return fail(res.error);
      toast.success(`Delivery taken back${who ? ` from ${who}` : ""}`);
      await refresh();
    });

  const manualRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  const backStop = data.rows.find((r) => r.id === backId);
  const deliveredInv = data.readyInvoices.find((o) => o.id === deliveredId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ring-1 ring-inset",
            offline ? "bg-red-50 text-red-700 ring-red-600/20" : "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
          )}
        >
          {offline ? (
            <WifiOffIcon className="size-3.5" />
          ) : (
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
            </span>
          )}
          {offline ? "Connection lost. Retrying…" : `Live · updated ${clock(data.at)}`}
        </span>
        <Button type="button" variant="outline" size="sm" disabled={refreshing} onClick={() => void manualRefresh()}>
          <RefreshCwIcon className={cn(refreshing && "animate-spin")} />
          Refresh now
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Delivery men on route" value={`${onRoute} of ${data.men.length}`} />
        <Tile label="Stops still to deliver" value={String(open.length)} sub={`${open.filter((r) => r.status === "out").length} out now`} />
        <Tile label="Finished today" value={String(finished.length)} sub={`${finished.filter((r) => r.status === "delivered").length} fully delivered`} />
        <Tile label="Collected today" value={fmtMoney(collected)} tone="green" />
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0" />
          {error}
        </div>
      )}

      <section>
        <h2 className="mb-2 text-sm font-semibold text-foreground">Delivery men</h2>
        {data.men.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-card px-4 py-8 text-center text-sm text-muted-foreground">
            No delivery men yet.{" "}
            <Link className="font-medium text-primary underline-offset-4 hover:underline" href="/team">
              Add one in Team &amp; logins
            </Link>{" "}
            (role: Delivery man) and they get a link to set their password.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.men.map((m) => {
              const total = m.toGo + m.done;
              const s = MAN_STATE[m.state];
              const active = man === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMan(active ? null : m.id)}
                  aria-pressed={active}
                  className={cn(
                    "rounded-xl border bg-card p-4 text-left shadow-xs transition-all outline-none hover:border-sky-300 hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    active && "border-sky-500 ring-2 ring-sky-500/20",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold text-muted-foreground uppercase">{initials(m.name)}</span>
                      <span className="truncate font-semibold text-foreground">{m.name}</span>
                    </span>
                    <Badge label={s.label} tone={s.tone} />
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-500" style={{ width: total ? `${(m.done / total) * 100}%` : "0%" }} />
                  </div>
                  <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
                    <span>
                      {m.done} of {total} done · {m.toGo} to go
                    </span>
                    <span className="font-medium text-emerald-700">{fmtMoney(m.collected)} collected</span>
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground/80">{m.lastAt ? `Last activity ${timeAgo(m.lastAt, now)}` : "No activity today"}</div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">
            Stops {man !== null && <span className="font-normal text-muted-foreground">· {data.men.find((m) => m.id === man)?.name}</span>}
          </h2>
          <div className="flex items-center gap-3">
            {man !== null && (
              <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => setMan(null)}>
                Show everyone
              </button>
            )}
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              Status
              <select className="input h-8 w-auto py-1 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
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
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">{statusFilter || man !== null ? "No stops match." : "No stops yet today."}</div>
        ) : (
          <>
            {/* Phones: one card per stop. */}
            <ul className="divide-y md:hidden">
              {sorted.map((r) => (
                <li key={r.id} className="space-y-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-foreground">{r.customer}</div>
                      <StopRefs r={r} />
                    </div>
                    <StopActions r={r} onTakeBack={() => setBackId(r.id)} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Badge label={DELIVERY_LABEL[r.status]} tone={DELIVERY_TONE[r.status]} />
                    <span className="inline-flex items-center gap-1">
                      <TruckIcon className="size-3.5" />
                      {r.man}
                    </span>
                    <span>
                      · Given {hm(r.assignedAt)}
                      {r.startedAt && ` · Left ${hm(r.startedAt)}`}
                      {r.completedAt && ` · Done ${hm(r.completedAt)}`}
                    </span>
                  </div>
                  <StopOutcome r={r} />
                  <dl className="grid grid-cols-3 gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Value</dt>
                      <dd className="font-medium tabular-nums">{fmtMoney(r.planned)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Billed</dt>
                      <dd className="font-medium tabular-nums">{r.invoiceId ? fmtMoney(r.billed) : "—"}</dd>
                      {r.kind === "invoice" && r.returned > 0 && <dd className="text-amber-700">{fmtMoney(r.returned)} returned</dd>}
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Received</dt>
                      <dd className={cn("font-medium tabular-nums", r.collected > 0 ? "text-emerald-700" : "text-muted-foreground")}>{r.invoiceId ? fmtMoney(r.collected) : "—"}</dd>
                      {r.toReceive > 0 && <dd className="text-sky-700">not received yet</dd>}
                    </div>
                  </dl>
                  {canReceive(r) && (
                    <Link href={receiveHref(r)} className="btn h-10 w-full border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100">
                      <HandCoinsIcon /> Receive payment
                    </Link>
                  )}
                </li>
              ))}
            </ul>

            {/* Tablet / desktop: table. */}
            <div className="hidden overflow-x-auto md:block">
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
                    <tr key={r.id} className="align-top">
                      <td className="whitespace-nowrap font-medium">{r.man}</td>
                      <td>
                        <div className="font-medium text-foreground">{r.customer}</div>
                        <StopRefs r={r} />
                        <StopOutcome r={r} />
                      </td>
                      <td>
                        <Badge label={DELIVERY_LABEL[r.status]} tone={DELIVERY_TONE[r.status]} />
                      </td>
                      <td className="num whitespace-nowrap">{fmtMoney(r.planned)}</td>
                      <td className="num whitespace-nowrap">
                        {r.invoiceId ? fmtMoney(r.billed) : "—"}
                        {r.kind === "invoice" && r.returned > 0 && <div className="text-xs font-normal text-amber-700">− {fmtMoney(r.returned)} returned</div>}
                        {r.kind === "invoice" && r.returned > 0 && <div className="text-xs font-normal text-muted-foreground">= {fmtMoney(r.billed - r.returned)} to pay</div>}
                      </td>
                      <td className={cn("num whitespace-nowrap font-medium", r.collected > 0 ? "text-emerald-700" : "text-muted-foreground")}>
                        {r.invoiceId ? fmtMoney(r.collected) : "—"}
                        {r.toReceive > 0 && <div className="text-xs font-normal text-sky-700">not received yet</div>}
                        {r.payMethod && r.collected > 0 && <div className="text-xs font-normal text-muted-foreground">{r.payMethod}</div>}
                      </td>
                      <td className="whitespace-nowrap text-xs text-muted-foreground">
                        <div>Given {hm(r.assignedAt)}</div>
                        {r.startedAt && <div>Left {hm(r.startedAt)}</div>}
                        {r.completedAt && <div>Done {hm(r.completedAt)}</div>}
                      </td>
                      <td className="w-0 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canReceive(r) && (
                            <Link href={receiveHref(r)} className="btn h-7 border-sky-200 bg-sky-50 px-2 text-xs text-sky-700 hover:bg-sky-100">
                              <HandCoinsIcon className="size-3.5" /> Receive payment
                            </Link>
                          )}
                          <StopActions r={r} onTakeBack={() => setBackId(r.id)} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">Ready to hand out ({waiting})</h2>
            <p className="text-xs text-muted-foreground">Invoices made but not delivered yet. Tick the ones for one delivery man, or use “Assign to delivery man” in Sales Invoices.</p>
          </div>
          <button
            type="button"
            className="btn-primary w-full sm:w-auto"
            disabled={!chosen.length || !data.deliveryMen.length}
            onClick={() => {
              setError(null);
              setToMan(data.deliveryMen.length === 1 ? String(data.deliveryMen[0].id) : "");
              setAssigning(true);
            }}
          >
            <UserPlusIcon />
            Assign {chosen.length ? `${chosen.length} selected` : "selected"}…
          </button>
        </div>
        {waiting === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">Nothing waiting. New invoices show up here until they are delivered.</div>
        ) : (
          <>
            <div className="border-b bg-muted/60 px-4 py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Invoiced · goods not delivered yet ({data.readyInvoices.length})</div>
            <ul className="divide-y">
              {data.readyInvoices.map((o) => (
                <li key={o.id} className={cn("flex items-center transition-colors hover:bg-muted/50", picked.has(o.id) && "bg-sky-50/70 dark:bg-sky-500/10")}>
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3 pl-4">
                    <input type="checkbox" className="size-4 shrink-0 accent-sky-600" checked={picked.has(o.id)} onChange={() => toggle(o.id)} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">{o.customer}</div>
                      <div className="truncate text-xs text-muted-foreground">
                        {[o.no, o.orderNo && `order ${o.orderNo}`, o.territory, o.address].filter(Boolean).join(" · ")}
                        {o.salesperson ? ` · booked by ${o.salesperson}` : ""}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-medium tabular-nums">{fmtMoney(o.amount)}</div>
                      <div className={cn("text-xs", o.open > 0 ? "text-amber-700" : "text-emerald-700")}>{o.open > 0 ? `${fmtMoney(o.open)} unpaid` : "Paid"}</div>
                    </div>
                  </label>
                  <div className="shrink-0 pr-3 pl-2">
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`More actions for ${o.no}`}>
                          <EllipsisIcon />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuItem title="Counter sale or pick-up: no delivery man needed" onSelect={() => setDeliveredId(o.id)}>
                          <PackageCheckIcon /> Mark delivered
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              ))}
            </ul>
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
            <span className="mt-1 block text-xs text-muted-foreground">Goods he brings back go here. Pick his van if you loaded it.</span>
          </label>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn" onClick={() => setAssigning(false)}>
              Cancel
            </button>
            <button type="button" className="btn-primary" disabled={pending || !toMan} onClick={assign}>
              {pending && <Loader2Icon className="animate-spin" />}
              {pending ? "Assigning…" : "Assign"}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={backId !== null}
        title="Take back this delivery?"
        confirmLabel="Take back"
        tone="warning"
        pending={pending}
        onConfirm={() => backId !== null && takeBack(backId)}
        onClose={() => setBackId(null)}
      >
        <p>{backStop ? `${backStop.customer} is removed from ${backStop.man}'s list. You can assign it again afterwards.` : "The stop is removed from the delivery man's list."}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={deliveredId !== null}
        title="Mark as delivered?"
        confirmLabel="Mark delivered"
        tone="info"
        pending={pending}
        onConfirm={() => deliveredId !== null && markDelivered(deliveredId)}
        onClose={() => setDeliveredId(null)}
      >
        <p>{deliveredInv ? `${deliveredInv.no} for ${deliveredInv.customer}` : "This invoice"} is marked as delivered without a delivery man (counter sale or pick-up).</p>
      </ConfirmDialog>
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("");

/** "Order · SO-12 · INV-30" links under the shop name. */
/** What actually happened at a finished stop: delivered pieces, returned pieces and why. */
function StopOutcome({ r }: { r: Stop }) {
  if (isOpenDelivery(r.status)) return r.note ? <div className="mt-0.5 max-w-xs text-xs text-amber-700">{r.note}</div> : null;
  if (!r.lines.length) return r.note ? <div className="mt-0.5 max-w-xs text-xs text-amber-700">{r.note}</div> : null;
  const planned = r.lines.reduce((t, l) => t + l.planned, 0);
  const delivered = r.lines.reduce((t, l) => t + l.delivered, 0);
  const short = r.lines.filter((l) => l.delivered < l.planned);
  return (
    <div className="mt-1 max-w-xs space-y-0.5 text-xs">
      <div className={delivered === planned ? "text-emerald-700" : "text-foreground"}>
        Delivered {delivered} of {planned} pcs
      </div>
      {short.map((l, i) => (
        <div key={i} className="text-amber-700">
          {l.planned - l.delivered} pcs {l.item} {r.kind === "invoice" ? "returned" : "not delivered"}
          {l.reason ? ` — ${SHORT_REASONS[l.reason as keyof typeof SHORT_REASONS] ?? l.reason}` : ""}
        </div>
      ))}
    </div>
  );
}

function StopRefs({ r }: { r: Stop }) {
  return (
    <div className="text-xs text-muted-foreground">
      <span className="mr-1 rounded bg-muted px-1 py-0.5 text-[10px] font-medium text-muted-foreground uppercase">{r.kind === "invoice" ? "Invoice" : "Order"}</span>
      {r.soNo && r.soId && (
        <Link className="hover:text-primary hover:underline" href={docHref("sales_order", r.soId)}>
          {r.soNo}
        </Link>
      )}
      {r.invoiceNo && r.invoiceId && (
        <>
          {r.soNo ? " · " : ""}
          <Link className="hover:text-primary hover:underline" href={docHref("sales_invoice", r.invoiceId)}>
            {r.invoiceNo}
          </Link>
        </>
      )}
    </div>
  );
}

/** Row "…" menu: open documents, receive payment, take back. */
function StopActions({ r, onTakeBack }: { r: Stop; onTakeBack: () => void }) {
  const items: ReactNode[] = [];
  if (r.soNo && r.soId)
    items.push(
      <DropdownMenuItem key="so" asChild>
        <Link href={docHref("sales_order", r.soId)}>Open order {r.soNo}</Link>
      </DropdownMenuItem>,
    );
  if (r.invoiceNo && r.invoiceId)
    items.push(
      <DropdownMenuItem key="inv" asChild>
        <Link href={docHref("sales_invoice", r.invoiceId)}>Open invoice {r.invoiceNo}</Link>
      </DropdownMenuItem>,
    );
  if (canReceive(r))
    items.push(
      <DropdownMenuItem key="pay" asChild>
        <Link href={receiveHref(r)}>
          <HandCoinsIcon /> Receive payment
        </Link>
      </DropdownMenuItem>,
    );
  const open = isOpenDelivery(r.status);
  if (!items.length && !open) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions for ${r.customer}`}>
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {items}
        {open && items.length > 0 && <DropdownMenuSeparator />}
        {open && (
          <DropdownMenuItem variant="destructive" onSelect={onTakeBack}>
            <Undo2Icon /> Take back
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "green" }) {
  return (
    <div className="rounded-xl border bg-card px-4 py-3 shadow-xs">
      <div className="truncate text-xs font-medium text-muted-foreground">{label}</div>
      <div className={cn("mt-1 truncate text-xl font-semibold tracking-tight tabular-nums sm:text-2xl", tone === "green" ? "text-emerald-700" : "text-foreground")}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
