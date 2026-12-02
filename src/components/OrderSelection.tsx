"use client";

import { FilePlus2Icon, Loader2Icon, TruckIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useMemo, useState, useTransition, type ReactNode } from "react";
import { invoiceOrdersAction } from "@/app/actions";
import { assignDeliveriesAction } from "@/app/delivery-actions";
import { toast } from "@/lib/toast";
import { Modal } from "./Modal";
import { PrintInvoicesButton } from "./PrintInvoices";

/** What the bulk bar needs to know about one order row (computed on the server). */
export type OrderRowInfo = {
  id: number;
  no: string;
  customer: string;
  /** Live invoices of this order. */
  invoiceIds: number[];
  /** Live invoices that are not delivered and not with a delivery man yet. */
  handOutIds: number[];
  /** Some quantity is not on an invoice yet. */
  billable: boolean;
};

type Ctx = {
  info: Record<number, OrderRowInfo>;
  selected: Set<number>;
  toggle: (id: number) => void;
  setMany: (ids: number[], on: boolean) => void;
  clear: () => void;
  men: { id: number; name: string }[];
};

const SelectionCtx = createContext<Ctx | null>(null);
const useSel = () => {
  const c = useContext(SelectionCtx);
  if (!c) throw new Error("OrderSelection used outside its provider");
  return c;
};

export function SelectionProvider({ info, men, children }: { info: OrderRowInfo[]; men: { id: number; name: string }[]; children: ReactNode }) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const byId = useMemo(() => Object.fromEntries(info.map((i) => [i.id, i])), [info]);
  const value = useMemo<Ctx>(
    () => ({
      info: byId,
      selected,
      men,
      toggle: (id) =>
        setSelected((s) => {
          const n = new Set(s);
          if (n.has(id)) n.delete(id);
          else n.add(id);
          return n;
        }),
      setMany: (ids, on) =>
        setSelected((s) => {
          const n = new Set(s);
          for (const id of ids) {
            if (on) n.add(id);
            else n.delete(id);
          }
          return n;
        }),
      clear: () => setSelected(new Set()),
    }),
    [byId, selected, men],
  );
  return <SelectionCtx.Provider value={value}>{children}</SelectionCtx.Provider>;
}

const box = "size-4 cursor-pointer rounded border-input accent-sky-600";

export function RowCheck({ id, label }: { id: number; label: string }) {
  const { selected, toggle } = useSel();
  return <input type="checkbox" className={box} checked={selected.has(id)} onChange={() => toggle(id)} aria-label={`Select ${label}`} />;
}

/** Header checkbox: selects / clears every order on the current page. */
export function SelectAllCheck({ ids }: { ids: number[] }) {
  const { selected, setMany } = useSel();
  const count = ids.filter((id) => selected.has(id)).length;
  const all = ids.length > 0 && count === ids.length;
  return (
    <input
      type="checkbox"
      className={box}
      checked={all}
      ref={(el) => {
        if (el) el.indeterminate = count > 0 && !all;
      }}
      onChange={() => setMany(ids, !all)}
      aria-label="Select all orders on this page"
    />
  );
}

/**
 * Sticky bar shown while rows are ticked. It offers only what EVERY ticked order can do:
 * print needs an invoice on each, assign needs an un-assigned undelivered invoice on each, create-invoice needs something left to bill.
 */
export function BulkBar() {
  const router = useRouter();
  const { selected, info, clear, men } = useSel();
  const [assignOpen, setAssignOpen] = useState(false);
  const [man, setMan] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const rows = [...selected].map((id) => info[id]).filter(Boolean);
  if (rows.length === 0) return null;

  const canPrint = rows.every((r) => r.invoiceIds.length > 0);
  const canAssign = rows.every((r) => r.handOutIds.length > 0);
  const canBill = rows.every((r) => r.billable);
  const none = !canPrint && !canAssign && !canBill;

  const handOutIds = rows.flatMap((r) => r.handOutIds);
  const printIds = rows.flatMap((r) => r.invoiceIds);

  const bill = () =>
    start(async () => {
      const res = await invoiceOrdersAction(rows.map((r) => r.id));
      if (!res.ok) return void toast.error(res.error);
      if (res.made) toast.success(`${res.made} invoice${res.made === 1 ? "" : "s"} created`);
      if (res.failed.length) toast.error(`${res.failed.length} not invoiced: ${[...new Set(res.failed)].join("; ")}`);
      clear();
      router.refresh();
    });

  const assign = () =>
    start(async () => {
      setError(null);
      const res = await assignDeliveriesAction({ invoiceIds: handOutIds, userId: man });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success(`${handOutIds.length} invoice${handOutIds.length === 1 ? "" : "s"} assigned to ${men.find((m) => String(m.id) === man)?.name ?? "delivery man"}`);
      setAssignOpen(false);
      clear();
      router.refresh();
    });

  return (
    <>
      <div className="no-print sticky bottom-3 z-20 mx-auto mt-3 flex w-fit max-w-full flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2 shadow-lg">
        <span className="text-sm font-medium">{rows.length} selected</span>
        {canPrint && (
          <PrintInvoicesButton ids={printIds} label={`Print invoice${printIds.length === 1 ? "" : "s"}`} className="h-8" />
        )}
        {canAssign && (
          <button
            type="button"
            className="btn h-8"
            onClick={() => {
              setError(null);
              setMan(men.length === 1 ? String(men[0].id) : "");
              setAssignOpen(true);
            }}
          >
            <TruckIcon /> Assign to delivery man
          </button>
        )}
        {canBill && (
          <button type="button" className="btn h-8" disabled={pending} onClick={bill}>
            {pending ? <Loader2Icon className="animate-spin" /> : <FilePlus2Icon />} Create invoice{rows.length === 1 ? "" : "s"}
          </button>
        )}
        {none && <span className="text-xs text-muted-foreground">These orders are at different steps. Select orders that are at the same step.</span>}
        <button type="button" className="btn h-8 border-transparent bg-transparent text-muted-foreground shadow-none" onClick={clear} aria-label="Clear selection">
          <XIcon /> Clear
        </button>
      </div>

      <Modal
        open={assignOpen}
        title={`Assign ${handOutIds.length} invoice${handOutIds.length === 1 ? "" : "s"}`}
        subtitle="They appear on the delivery man's phone straight away."
        onClose={() => setAssignOpen(false)}
      >
        {men.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            You have no delivery men yet.{" "}
            <Link className="font-medium text-primary underline underline-offset-2" href="/team">
              Add one in Team &amp; logins
            </Link>
            .
          </p>
        ) : (
          <div className="space-y-3">
            <ul className="max-h-40 overflow-y-auto rounded-lg border bg-muted/30 px-3 py-2 text-sm">
              {rows.map((r) => (
                <li key={r.id}>
                  <span className="font-medium">{r.no}</span> <span className="text-muted-foreground">· {r.customer}</span>
                </li>
              ))}
            </ul>
            <label className="block">
              <span className="label">Delivery man *</span>
              <select className="input" value={man} onChange={(e) => setMan(e.target.value)}>
                <option value="">Select…</option>
                {men.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn" onClick={() => setAssignOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn-primary" disabled={pending || !man} onClick={assign}>
                {pending && <Loader2Icon className="animate-spin" />}
                {pending ? "Assigning…" : "Assign"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
