"use client";

import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";
import { saveMasterAction } from "@/app/actions";
import type { MasterKind } from "@/lib/docs-meta";
import { flashHref } from "./Flash";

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
        { k: "hasBatch", label: "Track batch & expiry", type: "bool" },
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

const DEFAULTS: Record<string, unknown> = {
  active: true,
  pcsPerCarton: 1,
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
      setError(`Please fill in: ${empty.map((f) => f.label).join(", ")}.`);
      return;
    }
    start(async () => {
      setError(null);
      const res = await saveMasterAction(kind, v, editId ?? undefined);
      if (!res.ok) return setError(res.error);
      if (onSaved) return onSaved(res.row ?? {});
      const name = String(v.name ?? "").trim();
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
              <div className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 cursor-pointer accent-sky-600"
                  aria-labelledby={`mf-${kind}-${f.k}`}
                  checked={Boolean(v[f.k])}
                  onChange={(e) =>
                    setV((s) => ({ ...s, [f.k]: e.target.checked }))
                  }
                />
                <span id={`mf-${kind}-${f.k}`} className="select-none">
                  {f.label}
                </span>
              </div>
            ) : (
              <>
                <label className="label">
                  {f.label}
                  {isRequired(f) && <span className="text-red-600"> *</span>}
                </label>
                {f.type === "suggest" ? (
                  <>
                    <input
                      className={`input ${missing.has(f.k) ? "border-red-400 bg-red-50/40" : ""}`}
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
                            className={`rounded-full border px-2 py-0.5 text-[11px] ${
                              on
                                ? "border-sky-500 bg-sky-50 text-sky-800"
                                : "border-slate-200 text-slate-600 hover:border-sky-300 hover:text-sky-700"
                            }`}
                          >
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
                    className={`input ${missing.has(f.k) ? "border-red-400 bg-red-50/40" : ""}`}
                    inputMode={f.type === "number" ? "decimal" : undefined}
                    value={String(v[f.k] ?? "")}
                    onChange={(e) => update(f.k, e.target.value)}
                  />
                )}
                {missing.has(f.k) ? (
                  <div className="mt-0.5 text-xs font-medium text-red-600">
                    {f.label} is required
                  </div>
                ) : (
                  "hint" in f &&
                  f.hint && (
                    <div className="mt-0.5 text-xs text-slate-500">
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
      {error && (
        <div
          className={`rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 ${grid ? "sm:col-span-2" : ""}`}
        >
          {error}
        </div>
      )}
      <div
        className={`flex gap-2 ${grid ? "justify-end border-t border-slate-100 pt-3 sm:col-span-2" : ""}`}
      >
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button className="btn-primary" disabled={pending}>
          {pending
            ? "Saving…"
            : editId
              ? "Save changes"
              : popup
                ? "Save & select"
                : "Add"}
        </button>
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
      ? "border-slate-200 bg-slate-50"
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
          <div className="flex items-center overflow-hidden rounded-md border border-slate-300 bg-white focus-within:border-sky-500">
            <input
              className="w-20 px-2 py-1.5 text-right font-semibold tabular-nums outline-none"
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
            <span className="border-l border-slate-200 bg-slate-50 px-2 py-1.5 text-sm text-slate-500">
              %
            </span>
          </div>
        </div>
        <div className="pb-1 text-sm">
          {pct === null ? (
            <span className="text-slate-500">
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
                <div className="text-xs text-slate-600">
                  = {rs(Math.abs(profit) * ppc)} per carton of {ppc}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      <div className="mt-1 text-xs text-slate-500">
        Type a % to fill the selling rate, or change the selling rate to see the
        %.
      </div>
    </div>
  );
}
