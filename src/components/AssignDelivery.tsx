"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { assignDeliveriesAction } from "@/app/delivery-actions";
import { Modal } from "./Modal";

/** "Assign delivery →" on an invoice row: pick a delivery man, and the invoice appears on his phone. */
export function AssignDelivery({ invoiceId, no, customer, men }: { invoiceId: number; no: string; customer: string; men: { id: number; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [man, setMan] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const assign = () =>
    start(async () => {
      setError(null);
      const res = await assignDeliveriesAction({ invoiceIds: [invoiceId], userId: man });
      if (!res.ok) return setError(res.error);
      setOpen(false);
      router.refresh();
    });

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setMan(men.length === 1 ? String(men[0].id) : "");
          setOpen(true);
        }}
        className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100"
      >
        Assign to delivery man →
      </button>
      <Modal open={open} title={`Assign ${no}`} subtitle={`${customer} · it appears on the delivery man's phone straight away.`} onClose={() => setOpen(false)}>
        {men.length === 0 ? (
          <p className="text-sm text-slate-600">
            You have no delivery men yet.{" "}
            <Link className="text-sky-700 underline" href="/team">
              Add one in Team &amp; logins
            </Link>{" "}
            (role: Delivery man).
          </p>
        ) : (
          <div className="space-y-3">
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
            {error && <p className="text-sm text-red-700">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn-primary" disabled={pending || !man} onClick={assign}>
                {pending ? "Assigning…" : "Assign"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
