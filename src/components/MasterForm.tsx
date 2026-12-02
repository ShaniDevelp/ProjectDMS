"use client";

import { CheckIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import { saveMasterAction } from "@/app/actions";
import { Checkbox } from "@/components/ui/checkbox";
import type { MasterKind } from "@/lib/docs-meta";
import { toast } from "@/lib/toast";
import { forgetDialog } from "./DialogLink";
import { flashHref } from "./Flash";
import { FormAlert, PendingButton } from "./FormBits";

type Opt = { id: number; name: string };
type FieldDef =
  | {
      k: string;
      label: string;
      type: "text" | "number";
      required?: boolean;
      hint?: string;
    }
  | { k: string; label: string; type: "bool"; hint?: string }
  | {
      k: string;
      label: string;
      type: "suggest";
      placeholder: string;
      suggestions: string[];
      required?: boolean;
      hint?: string;
    }
  | {
      k: string;
      label: string;
      type: "select";
      options: { value: string; label: string }[];
    };

/** Common customer types, offered as suggestions. Users can type any other type. */
export const CUSTOMER_TYPE_SUGGESTIONS = [
  "Retail shop",
  "Cash & Carry",
  "Wholesaler",
  "Supermarket / Mart",
  "General store (Kiryana)",
  "Medical store / Pharmacy",
  "Bakery",
  "Pan shop / Kiosk",
  "Hotel / Restaurant",
  "Sub-distributor",
  "Institution (school / office)",
];

function fields(
  kind: MasterKind,
  o: { territories: Opt[]; salespersons: Opt[]; customerTypes: string[] },
): FieldDef[] {
  const opt = (xs: Opt[]) => [
    { value: "", label: "—" },
    ...xs.map((x) => ({ value: String(x.id), label: x.name })),
  ];
  switch (kind) {
    case "items":
      return [
        { k: "code", label: "Code / SKU", type: "text", required: true },
        { k: "name", label: "Name", type: "text", required: true },
        {
          k: "pcsPerCarton",
          label: "Pieces per carton",
          type: "number",
          hint: "1 if sold only by piece",
        },
        { k: "buyRate", label: "Buying rate / piece", type: "number" },
        { k: "sellRate", label: "Selling rate / piece", type: "number" },
        {
          k: "reorderLevel",
          label: "Reorder level (pcs)",
          type: "number",
          hint: "Low-stock alert below this",
        },
        {
          k: "hasBatch",
          label: "Track batch & expiry",
          type: "bool",
          hint: "Batch no. and expiry are entered when receiving stock (GRN). Sales take the soonest-expiring batch first. See them in Stock report → Batches by expiry.",
        },
        { k: "active", label: "Active", type: "bool" },
      ];
    case "customers":
      return [
        { k: "name", label: "Shop name", type: "text", required: true },
        {
          k: "customerType",
          label: "Customer type",
          type: "suggest",
          required: true,
          placeholder: "e.g. Retail shop, Cash & Carry, Wholesaler…",
          // Types already in use first, then the common ones; no duplicates (case-insensitive).
          suggestions: [
            ...o.customerTypes,
            ...CUSTOMER_TYPE_SUGGESTIONS,
          ].filter(
            (t, i, all) =>
              all.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i,
          ),
          hint: "Pick a suggestion or type your own",
        },
        { k: "ownerName", label: "Owner name", type: "text", required: true },
        {
          k: "phone",
          label: "Phone",
          type: "text",
          required: true,
          hint: "e.g. 0300-1234567",
        },
        { k: "address", label: "Address", type: "text", required: true },
        {
          k: "territoryId",
          label: "Territory",
          type: "select",
          options: opt(o.territories),
        },
        {
          k: "salespersonId",
          label: "Salesperson",
          type: "select",
          options: opt(o.salespersons),
        },
        {
          k: "creditLimit",
          label: "Credit limit (Rs)",
          type: "number",
          hint: "Empty = no limit, 0 = cash only",
        },
        {
          k: "creditDays",
          label: "Credit days",
          type: "number",
          hint: "Bill due after this many days",
        },
        { k: "creditOverride", label: "Allow over credit limit", type: "bool" },
        { k: "blocked", label: "Blocked", type: "bool" },
      ];
    case "suppliers":
      return [
        { k: "name", label: "Name", type: "text", required: true },
        { k: "phone", label: "Phone", type: "text" },
        { k: "address", label: "Address", type: "text" },
        {
          k: "leadDays",
          label: "Delivery time (days)",
          type: "number",
          hint: "Days from ordering until goods arrive. Smart reorder uses it.",
        },
      ];
    case "warehouses":
      return [
        { k: "name", label: "Name", type: "text", required: true },
        {
          k: "kind",
          label: "Type",
          type: "select",
          options: [
            { value: "godown", label: "Warehouse (godown)" },
            { value: "van", label: "Van" },
          ],
        },
        { k: "active", label: "Active", type: "bool" },
      ];
    case "salespersons":
      return [
        { k: "name", label: "Name", type: "text", required: true },
        { k: "phone", label: "Phone", type: "text" },
        { k: "active", label: "Active", type: "bool" },
      ];
    case "territories":
      return [
        { k: "name", label: "Name", type: "text", required: true },
        {
          k: "parentId",
          label: "Part of",
          type: "select",
          options: opt(o.territories),
        },
      ];
  }
}

/** "Customer saved", "Item saved"… for the quick-add popups. */
const SAVED_LABEL: Record<MasterKind, string> = {
  customers: "Customer",
  items: "Item",
  suppliers: "Supplier",
  warehouses: "Warehouse",
  salespersons: "Salesperson",
  territories: "Area",
};

const DEFAULTS: Record<string, unknown> = {
  active: true,
  pcsPerCarton: 1,
  leadDays: 3,
  kind: "godown",
  creditDays: 0,
};

export function MasterForm({
  kind,
  initial,
  editId,
  territories,
  salespersons,
  customerTypes = [],
  onSaved,
  onCancel,
  dialog = false,
  returnHref,
}: {
  kind: MasterKind;
  initial: Record<string, unknown> | null;
  editId: number | null;
  territories: Opt[];
  salespersons: Opt[];
  /** Customer types already used, suggested first. */
  customerTypes?: string[];
  /** Popup mode: called with the saved row instead of navigating to the master list. */
  onSaved?: (row: Record<string, unknown>) => void;
  onCancel?: () => void;
  /** Shown in a popup on the Setup page: two-column layout, then back to `returnHref` after saving. */
  dialog?: boolean;
  /** Where to go after saving (keeps the list's filters). Defaults to the Setup list. */
  returnHref?: string;
}) {
  const popup = Boolean(onSaved);
  const grid = popup || dialog;
  const router = useRouter();
  const defs = fields(kind, { territories, salespersons, customerTypes });
  const [v, setV] = useState<Record<string, unknown>>(() => {
    const base: Record<string, unknown> = {};
    for (const f of defs)
      base[f.k] =
        initial?.[f.k] ?? DEFAULTS[f.k] ?? (f.type === "bool" ? false : "");
    return base;
  });
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const isRequired = (f: FieldDef) => "required" in f && !!f.required;
  const update = (k: string, val: unknown) => {
    setV((s) => ({ ...s, [k]: val }));
    if (missing.has(k))
      setMissing((m) => new Set([...m].filter((x) => x !== k)));
  };

  const submit = () => {
    // Check required fields here first so every missing one is highlighted at once.
    const empty = defs.filter(
      (f) => isRequired(f) && !String(v[f.k] ?? "").trim(),
    );
    if (empty.length) {
      setMissing(new Set(empty.map((f) => f.k)));
      const msg = `Please fill in: ${empty.map((f) => f.label).join(", ")}.`;
      toast.error(msg);
      setError(msg);
      return;
    }
    start(async () => {
      setError(null);
      const res = await saveMasterAction(kind, v, editId ?? undefined);
      if (!res.ok) {
        toast.error(res.error);
        return setError(res.error);
      }
      const name = String(v.name ?? "").trim();
      if (onSaved) {
        toast.success(`${SAVED_LABEL[kind]} saved${name ? `: ${name}` : ""}`);
        return onSaved(res.row ?? {});
      }
      // Navigating with a ?msg= flash shows the success toast.
      forgetDialog();
      router.push(
        flashHref(
          returnHref ?? `/masters/${kind}`,
          editId ? `${name} updated.` : `${name} added.`,
        ),
        { scroll: false },
      );
      router.refresh();
      if (!editId)
        setV(() =>
          Object.fromEntries(
            defs.map((f) => [
              f.k,
              DEFAULTS[f.k] ?? (f.type === "bool" ? false : ""),
            ]),
          ),
        );
    });
  };

  return (
    <form
      className={grid ? "grid gap-x-4 gap-y-3 sm:grid-cols-2" : "space-y-3"}
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        submit();
      }}
    >
      {defs.map((f) => (
        <Fragment key={f.k}>
          <div
            className={grid && (f.type === "bool" || f.type === "suggest" || f.k === "address") ? "sm:col-span-2" : undefined}
          >
            {f.type === "bool" ? (
              // Only the box toggles; the text is a plain caption (still announced via aria-labelledby).
              <div className="rounded-lg border bg-muted/30 px-3 py-2.5 text-sm">
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    className="cursor-pointer bg-card"
                    aria-labelledby={`mf-${kind}-${f.k}`}
                    aria-describedby={f.hint ? `mf-${kind}-${f.k}-hint` : undefined}
                    checked={Boolean(v[f.k])}
                    onCheckedChange={(c) =>
                      setV((s) => ({ ...s, [f.k]: c === true }))
                    }
                  />
                  <span id={`mf-${kind}-${f.k}`} className="select-none font-medium">
                    {f.label}
                  </span>
                  {/* Saved batch-tracked item: jump straight to its batches. */}
                  {kind === "items" &&
                    f.k === "hasBatch" &&
                    editId &&
                    Boolean(initial?.hasBatch) &&
                    Boolean(v.hasBatch) &&
                    Boolean(initial?.code) && (
                      <Link
                        href={`/reports/stock?q=${encodeURIComponent(String(initial?.code))}#batches`}
                        className="ml-auto text-xs font-medium text-sky-700 hover:underline"
                      >
                        View batches →
                      </Link>
                    )}
                </div>
                {f.hint && (
                  <div
                    id={`mf-${kind}-${f.k}-hint`}
                    className="mt-1 pl-[26px] text-xs text-muted-foreground"
                  >
                    {f.hint}
                  </div>
                )}
              </div>
            ) : (
              <>
                <label className="label">
                  {f.label}
                  {isRequired(f) && <span className="text-destructive"> *</span>}
                </label>
                {f.type === "suggest" ? (
                  <>
                    <input
                      className={`input ${missing.has(f.k) ? "border-red-400 bg-red-50/40" : ""}`}
                      aria-invalid={missing.has(f.k) || undefined}
                      list={`mf-${kind}-${f.k}-list`}
                      placeholder={f.placeholder}
                      autoComplete="off"
                      value={String(v[f.k] ?? "")}
                      onChange={(e) => update(f.k, e.target.value)}
                    />
                    <datalist id={`mf-${kind}-${f.k}-list`}>
                      {f.suggestions.map((t) => (
                        <option key={t} value={t} />
                      ))}
                    </datalist>
                    {/* One-tap chips for the most common types. */}
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {f.suggestions.slice(0, 6).map((t) => {
                        const on =
                          String(v[f.k] ?? "").toLowerCase() ===
                          t.toLowerCase();
                        return (
                          <button
                            key={t}
                            type="button"
                            onClick={() => update(f.k, on ? "" : t)}
                            aria-pressed={on}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                              on
                                ? "border-sky-500 bg-sky-50 text-sky-800"
                                : "bg-card text-muted-foreground hover:border-sky-300 hover:text-sky-700"
                            }`}
                          >
                            {on && <CheckIcon className="size-3" aria-hidden />}
                            {t}
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : f.type === "select" ? (
                  <select
                    className="input"
                    value={String(v[f.k] ?? "")}
                    onChange={(e) => update(f.k, e.target.value)}
                  >
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className={`input ${missing.has(f.k) ? "border-red-400 bg-red-50/40" : ""} ${f.type === "number" ? "tabular-nums" : ""}`}
                    aria-invalid={missing.has(f.k) || undefined}
                    inputMode={f.type === "number" ? "decimal" : undefined}
                    value={String(v[f.k] ?? "")}
                    onChange={(e) => update(f.k, e.target.value)}
                  />
                )}
                {missing.has(f.k) ? (
                  <div className="mt-1 text-xs font-medium text-destructive animate-in fade-in-0 slide-in-from-top-1">
                    {f.label} is required
                  </div>
                ) : (
                  "hint" in f &&
                  f.hint && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {f.hint}
                    </div>
                  )
                )}
              </>
            )}
          </div>
          {kind === "items" && f.k === "sellRate" && (
            <MarginBox
              buy={Number(v.buyRate) || 0}
              sell={Number(v.sellRate) || 0}
              ppc={Number(v.pcsPerCarton) || 1}
              wide={grid}
              onSell={(s) => update("sellRate", s)}
            />
          )}
        </Fragment>
      ))}
      <FormAlert className={grid ? "sm:col-span-2" : undefined}>{error}</FormAlert>
      <div
        className={`flex flex-wrap gap-2 ${grid ? "justify-end border-t pt-4 sm:col-span-2" : ""}`}
      >
        {onCancel && (
          <button type="button" className="btn" disabled={pending} onClick={onCancel}>
            Cancel
          </button>
        )}
        <PendingButton pending={pending} pendingLabel="Saving…">
          {editId ? "Save changes" : popup ? "Save & select" : "Add"}
        </PendingButton>
        {editId && !popup && !onCancel && (
          <button
            type="button"
            className="btn"
            onClick={() => router.push(`/masters/${kind}`)}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

/**
 * What the distributor earns on one piece: selling rate − buying rate.
 * "Margin %" is on the buying price (buy 100, sell 110 → 10%). Typing a % fills the selling rate.
 */
function MarginBox({
  buy,
  sell,
  ppc,
  wide,
  onSell,
}: {
  buy: number;
  sell: number;
  ppc: number;
  wide: boolean;
  onSell: (v: string) => void;
}) {
  const profit = sell - buy;
  const pct = buy > 0 && sell > 0 ? (profit / buy) * 100 : null;
  const [typing, setTyping] = useState<string | null>(null);
  const shown =
    typing ?? (pct === null ? "" : String(Math.round(pct * 100) / 100));
  const tone =
    pct === null
      ? "bg-muted/40"
      : profit < 0
        ? "border-red-200 bg-red-50"
        : "border-emerald-200 bg-emerald-50";
  const rs = (x: number) =>
    `Rs ${x.toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;
  return (
    <div
      className={`rounded-lg border px-3 py-2.5 ${tone} ${wide ? "sm:col-span-2" : ""}`}
    >
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label">Your margin %</label>
          <div className="flex h-9 items-center overflow-hidden rounded-md border border-input bg-card shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/40">
            <input
              className="w-20 bg-transparent px-2 text-right font-semibold tabular-nums outline-none disabled:cursor-not-allowed"
              inputMode="decimal"
              placeholder={buy > 0 ? "0" : "–"}
              disabled={buy <= 0}
              value={shown}
              onFocus={() => setTyping(shown)}
              onBlur={() => setTyping(null)}
              onChange={(e) => {
                const t = e.target.value.replace(/[^0-9.-]/g, "");
                setTyping(t);
                const p = Number(t);
                if (t !== "" && Number.isFinite(p))
                  onSell(String(Math.round(buy * (1 + p / 100) * 100) / 100));
              }}
            />
            <span className="flex h-full items-center border-l bg-muted px-2 text-sm text-muted-foreground">
              %
            </span>
          </div>
        </div>
        <div className="pb-1 text-sm">
          {pct === null ? (
            <span className="text-muted-foreground">
              Enter buying and selling rate to see what you earn.
            </span>
          ) : (
            <>
              <div
                className={
                  profit < 0
                    ? "font-medium text-red-700"
                    : "font-medium text-emerald-800"
                }
              >
                {profit < 0 ? "Loss" : "You earn"} {rs(Math.abs(profit))} per
                piece ({pct.toFixed(1)}% on buying price)
              </div>
              {ppc > 1 && (
                <div className="text-xs text-muted-foreground">
                  = {rs(Math.abs(profit) * ppc)} per carton of {ppc}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <div className="mt-1 text-xs text-muted-foreground">
        Type a % to fill the selling rate, or change the selling rate to see the
        %.
      </div>
    </div>
  );
}
