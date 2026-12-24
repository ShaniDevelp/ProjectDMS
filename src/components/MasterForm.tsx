"use client";

import { CheckIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState, useTransition } from "react";
import { itemStockOptionsAction, saveMasterAction } from "@/app/actions";
import { saveRepMasterAction } from "@/app/rep-actions";
import { Checkbox } from "@/components/ui/checkbox";
import type { MasterKind } from "@/lib/docs-meta";
import { toast } from "@/lib/toast";
import { forgetDialog } from "./DialogLink";
import { ExpiryInput } from "./ExpiryInput";
import { MultiSelect } from "./MultiSelect";
import { flashHref } from "./Flash";
import { FormAlert, PendingButton } from "./FormBits";

type Opt = { id: number; name: string };
/** An area: a city (parent_id null) or a sub-area inside one. */
type AreaOpt = { id: number; name: string; parent_id?: number | null };
type Vals = Record<string, unknown>;
/** `when`: only shown (and only required) while it returns true. */
type Base = { k: string; label: string; when?: (v: Vals) => boolean };
type FieldDef = Base &
  (
    | { type: "text" | "number" | "date" | "expiry"; required?: boolean; placeholder?: string }
    | { type: "bool" }
    | { type: "suggest"; placeholder: string; suggestions: string[]; required?: boolean }
    | { type: "select"; options: { value: string; label: string }[]; required?: boolean }
    /** One of a few cards (e.g. City / Sub-area, or a role). */
    | { type: "choice"; options: { value: string; label: string }[]; required?: boolean }
    /** Like `choice`, but several can be on (employee roles). Saves a list. */
    | { type: "roles"; options: { value: string; label: string }[]; required?: boolean }
    /** City first, then (if it has any) one of its sub-areas. Saves one territory id. */
    | { type: "area" }
    /** Several areas (cities and sub-areas). Saves a list of territory ids. */
    | { type: "areas" }
  );

const WIDE: FieldDef["type"][] = ["bool", "suggest", "choice", "roles", "area", "areas"];

/** Administrator stands alone; salesperson and delivery can be combined. */
function toggleRole(list: string[], r: string): string[] {
  if (r === "admin") return list.includes("admin") ? [] : ["admin"];
  const rest = list.filter((x) => x !== "admin");
  return rest.includes(r) ? rest.filter((x) => x !== r) : [...rest, r];
}
const isEmpty = (x: unknown) => (Array.isArray(x) ? x.length === 0 : !String(x ?? "").trim());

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

/** Suppliers and warehouses for "Add to stock" on a new item; null = not loaded yet. */
type StockOpts = { suppliers: Opt[]; warehouses: Opt[] } | null;

function fields(
  kind: MasterKind,
  o: { territories: AreaOpt[]; customerTypes: string[]; suppliers: Opt[]; newItem?: boolean; stock?: StockOpts },
): FieldDef[] {
  const cities = o.territories.filter((t) => !t.parent_id);
  switch (kind) {
    case "items":
      return [
        { k: "name", label: "Item name", type: "text", required: true, placeholder: "e.g. Ivax 2gm" },
        { k: "genericName", label: "Generic name", type: "text", placeholder: "e.g. Ceftriaxone" },
        {
          k: "supplierId",
          label: "Supplier",
          type: "select",
          options: [...o.suppliers.filter((x) => x.name.trim().toLowerCase() !== "other").map((x) => ({ value: String(x.id), label: x.name })), { value: "", label: "Other" }],
        },
        {
          k: "pcsPerCarton",
          label: "Pieces per carton",
          type: "number",
        },
        { k: "buyRate", label: "Buying rate / piece", type: "number" },
        { k: "sellRate", label: "Trade price (T.P) / piece", type: "number" },
        { k: "salesTaxPct", label: "Sale tax %", type: "number" },
        {
          k: "reorderLevel",
          label: "Reorder level (pcs)",
          type: "number",
        },
        {
          k: "hasBatch",
          label: "Track batch & expiry",
          type: "bool",
        },
        {
          k: "batchNo",
          label: "Batch No.",
          type: "text",
          placeholder: "e.g. A025069",
          when: (v) => Boolean(v.hasBatch),
        },
        { k: "expiryDate", label: "Expiry", type: "expiry", when: (v) => Boolean(v.hasBatch) },
        { k: "addStock", label: "Add to stock", type: "bool", when: () => Boolean(o.newItem) },
        { k: "stockQty", label: "Quantity (pcs)", type: "number", required: true, when: (v) => Boolean(o.newItem && v.addStock) },
        {
          k: "stockSupplier",
          label: "Supplier",
          type: "select",
          required: true,
          when: (v) => Boolean(o.newItem && v.addStock),
          options: [
            { value: "", label: o.stock ? "Pick a supplier…" : "Loading…" },
            ...(o.stock?.suppliers ?? []).map((x) => ({ value: String(x.id), label: x.name })),
            { value: "other", label: "Other" },
          ],
        },
        {
          k: "stockWarehouse",
          label: "Warehouse",
          type: "select",
          required: true,
          when: (v) => Boolean(o.newItem && v.addStock && (o.stock?.warehouses.length ?? 0) !== 1),
          options: [
            { value: "", label: o.stock ? "Pick a warehouse…" : "Loading…" },
            ...(o.stock?.warehouses ?? []).map((x) => ({ value: String(x.id), label: x.name })),
          ],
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
        },
        { k: "ownerName", label: "Owner name", type: "text", required: true },
        {
          k: "phone",
          label: "Phone",
          type: "text",
          required: true,
        },
        { k: "address", label: "Address", type: "text", required: true },
        { k: "licenseNo", label: "Licence no.", type: "text" },
        { k: "cnic", label: "CNIC", type: "text", placeholder: "e.g. 35202-1234567-1" },
        { k: "awhPct", label: "AWH tax %", type: "number" },
        {
          k: "territoryId",
          label: "Area",
          type: "area",
        },
        {
          k: "creditLimit",
          label: "Credit limit (Rs)",
          type: "number",
        },
        {
          k: "creditDays",
          label: "Credit days",
          type: "number",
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
        },
      ];
    case "warehouses":
      return [
        { k: "name", label: "Name", type: "text", required: true },
        { k: "active", label: "Active", type: "bool" },
      ];
    case "salespersons":
      return [
        { k: "name", label: "Name", type: "text", required: true },
        { k: "phone", label: "Phone", type: "text" },
        {
          k: "roles",
          label: "Role",
          type: "roles",
          required: true,
          options: [
            { value: "admin", label: "Administrator" },
            { value: "salesperson", label: "Salesperson" },
            { value: "delivery", label: "Delivery rider" },
          ],
        },
        {
          k: "territoryIds",
          label: "Areas they cover",
          type: "areas",
          when: (v) => Array.isArray(v.roles) && v.roles.includes("salesperson"),
        },
        { k: "active", label: "Active", type: "bool" },
      ];
    case "territories":
      return [
        {
          k: "level",
          label: "What are you adding?",
          type: "choice",
          required: true,
          options: [
            { value: "city", label: "Main area" },
            { value: "area", label: "Sub-area" },
          ],
        },
        {
          k: "parentId",
          label: "In which main area?",
          type: "select",
          required: true,
          when: (v) => v.level === "area",
          options: [{ value: "", label: cities.length ? "Pick a main area…" : "Add a main area first" }, ...cities.map((c) => ({ value: String(c.id), label: c.name }))],
        },
        { k: "name", label: "Name", type: "text", required: true, placeholder: "e.g. Lahore", when: (v) => v.level !== "area" },
        { k: "name", label: "Sub-area name", type: "text", required: true, placeholder: "e.g. Gulberg", when: (v) => v.level === "area" },
      ];
  }
}

/** "Customer saved", "Item saved"… for the quick-add popups. */
const SAVED_LABEL: Record<MasterKind, string> = {
  customers: "Customer",
  items: "Item",
  suppliers: "Supplier",
  warehouses: "Warehouse",
  salespersons: "Employee",
  territories: "Area",
};

/** Fields a salesperson fills in. Credit terms, costs and tax rates stay with the admin. */
const REP_FIELDS: Partial<Record<MasterKind, string[]>> = {
  customers: ["name", "customerType", "ownerName", "phone", "address", "licenseNo", "cnic", "territoryId"],
  items: ["name", "genericName", "pcsPerCarton", "sellRate", "hasBatch"],
};

const DEFAULTS: Record<string, unknown> = {
  active: true,
  pcsPerCarton: 1,
  leadDays: 3,
  creditDays: 0,
  level: "city",
  hasBatch: true,
  roles: ["salesperson"],
};

export function MasterForm({
  kind,
  initial,
  editId,
  territories,
  customerTypes = [],
  suppliers = [],
  onSaved,
  onCancel,
  dialog = false,
  returnHref,
  rep = false,
}: {
  kind: MasterKind;
  initial: Record<string, unknown> | null;
  editId: number | null;
  territories: AreaOpt[];
  /** Kept for callers; employee pickers are not part of these forms any more. */
  salespersons?: Opt[];
  /** Customer types already used, suggested first. */
  customerTypes?: string[];
  /** Items: who it is bought from ("Other" when none). */
  suppliers?: Opt[];
  /** Popup mode: called with the saved row instead of navigating to the master list. */
  onSaved?: (row: Record<string, unknown>) => void;
  onCancel?: () => void;
  /** Shown in a popup on the Setup page: two-column layout, then back to `returnHref` after saving. */
  dialog?: boolean;
  /** Where to go after saving (keeps the list's filters). Defaults to the Setup list. */
  returnHref?: string;
  /** Salesperson adding a shop / item: only the fields they may set, saved through the salesperson action. */
  rep?: boolean;
}) {
  const popup = Boolean(onSaved);
  const grid = popup || dialog;
  const router = useRouter();
  const newItem = kind === "items" && !editId && !rep;
  const [stockOpts, setStockOpts] = useState<StockOpts>(null);
  const allDefs = fields(kind, { territories, customerTypes, suppliers, newItem, stock: stockOpts }).filter((f) => !rep || (REP_FIELDS[kind] ?? []).includes(f.k));
  const [v, setV] = useState<Vals>(() => {
    const base: Vals = {};
    for (const f of allDefs) {
      const x = initial?.[f.k];
      if (f.type === "areas") base[f.k] = Array.isArray(x) ? x.map(String) : [];
      else if (f.type === "roles") base[f.k] = Array.isArray(x) && x.length ? x.map(String) : initial?.role ? [String(initial.role)] : DEFAULTS[f.k];
      else base[f.k] = x ?? DEFAULTS[f.k] ?? (f.type === "bool" ? false : "");
    }
    // Editing an area: it is a sub-area when it has a city above it.
    if (kind === "territories" && initial) base.level = initial.parentId ? "area" : "city";
    return base;
  });
  // "Add to stock" ticked: load suppliers / warehouses once; a single warehouse is picked for the user.
  const wantStock = newItem && Boolean(v.addStock);
  useEffect(() => {
    if (!wantStock || stockOpts) return;
    let live = true;
    itemStockOptionsAction()
      .then((o) => {
        if (!live) return;
        setStockOpts(o);
        if (o.warehouses.length === 1) setV((s) => (s.stockWarehouse ? s : { ...s, stockWarehouse: String(o.warehouses[0].id) }));
      })
      .catch(() => live && toast.error("Could not load suppliers"));
    return () => {
      live = false;
    };
  }, [wantStock, stockOpts]);
  /** Fields showing right now (some depend on others, e.g. sub-area → city). */
  const defs = allDefs.filter((f) => !f.when || f.when(v));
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
    const empty = defs.filter((f) => isRequired(f) && isEmpty(v[f.k]));
    if (empty.length) {
      setMissing(new Set(empty.map((f) => f.k)));
      const msg = `Please fill in: ${empty.map((f) => f.label).join(", ")}.`;
      toast.error(msg);
      setError(msg);
      return;
    }
    start(async () => {
      setError(null);
      const res =
        rep && (kind === "customers" || kind === "items")
          ? await saveRepMasterAction(kind, v)
          : await saveMasterAction(kind, v, editId ?? undefined);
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
            allDefs.map((f) => [
              f.k,
              DEFAULTS[f.k] ?? (f.type === "bool" ? false : f.type === "areas" ? [] : ""),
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
        <Fragment key={`${f.k}-${f.label}`}>
          <div
            className={`${grid && (WIDE.includes(f.type) || f.k === "address") ? "sm:col-span-2" : ""} ${f.when ? "duration-200 animate-in fade-in-0 slide-in-from-top-1" : ""}`}
          >
            {f.type === "bool" ? (
              // Only the box toggles; the text is a plain caption (still announced via aria-labelledby).
              <div className="rounded-lg border bg-muted/30 px-3 py-2.5 text-sm">
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    className="cursor-pointer bg-card"
                    aria-labelledby={`mf-${kind}-${f.k}`}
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
              </div>
            ) : (
              <>
                <label className="label">
                  {f.label}
                  {isRequired(f) && <span className="text-destructive"> *</span>}
                </label>
                {f.type === "choice" || f.type === "roles" ? (
                  <div role={f.type === "roles" ? "group" : "radiogroup"} aria-label={f.label} className={`grid gap-2 ${f.options.length === 3 ? "sm:grid-cols-3" : "grid-cols-2"}`}>
                    {f.options.map((o) => {
                      const list = Array.isArray(v[f.k]) ? (v[f.k] as string[]) : [];
                      const on = f.type === "roles" ? list.includes(o.value) : String(v[f.k] ?? "") === o.value;
                      return (
                        <button
                          key={o.value}
                          type="button"
                          role={f.type === "roles" ? "checkbox" : "radio"}
                          aria-checked={on}
                          onClick={() => update(f.k, f.type === "roles" ? toggleRole(list, o.value) : o.value)}
                          className={`rounded-xl border px-3 py-2.5 text-left transition-all duration-150 ${
                            on
                              ? "border-sky-500 bg-sky-50 ring-2 ring-sky-500/20"
                              : missing.has(f.k)
                                ? "border-red-300 bg-red-50/40"
                                : "bg-card hover:border-sky-300 hover:bg-muted/40"
                          }`}
                        >
                          <div className={`flex items-center gap-1.5 text-sm font-semibold ${on ? "text-sky-800" : "text-foreground"}`}>
                            <span className={`flex size-4 items-center justify-center rounded-full border ${on ? "border-sky-600 bg-sky-600 text-white" : "border-input"}`}>
                              {on && <CheckIcon className="size-3" aria-hidden />}
                            </span>
                            {o.label}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : f.type === "area" ? (
                  <AreaPicker territories={territories} value={String(v[f.k] ?? "")} onChange={(x) => update(f.k, x)} />
                ) : f.type === "areas" ? (
                  <MultiSelect
                    name={f.k}
                    options={areaOptions(territories)}
                    defaultValue={(v[f.k] as string[]) ?? []}
                    allLabel={territories.length ? "No areas yet — pick some" : "Add areas in Setup → Areas first"}
                    onChange={(x) => update(f.k, x)}
                    emptyMeansNone
                  />
                ) : f.type === "suggest" ? (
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
                    className={`input ${missing.has(f.k) ? "border-red-400 bg-red-50/40" : ""}`}
                    aria-invalid={missing.has(f.k) || undefined}
                    value={String(v[f.k] ?? "")}
                    onChange={(e) => update(f.k, e.target.value)}
                  >
                    {f.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : f.type === "expiry" ? (
                  <ExpiryInput invalid={missing.has(f.k)} value={String(v[f.k] ?? "")} onChange={(iso) => update(f.k, iso)} />
                ) : (
                  <input
                    className={`input ${missing.has(f.k) ? "border-red-400 bg-red-50/40" : ""} ${f.type === "number" ? "tabular-nums" : ""}`}
                    aria-invalid={missing.has(f.k) || undefined}
                    inputMode={f.type === "number" ? "decimal" : undefined}
                    type={f.type === "date" ? "date" : undefined}
                    placeholder={f.placeholder}
                    value={String(v[f.k] ?? "")}
                    onChange={(e) => update(f.k, e.target.value)}
                  />
                )}
                {missing.has(f.k) && (
                  <div className="mt-1 text-xs font-medium text-destructive animate-in fade-in-0 slide-in-from-top-1">
                    {f.label} is required
                  </div>
                )}
              </>
            )}
          </div>
          {kind === "items" && f.k === "sellRate" && !rep && (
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
          {pct === null ? null : (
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
    </div>
  );
}

/** Areas for a multi-select: each city, then its sub-areas as "City › Sub-area". */
export function areaOptions(territories: AreaOpt[]) {
  const cities = territories.filter((t) => !t.parent_id).sort((a, b) => a.name.localeCompare(b.name));
  return cities.flatMap((c) => [
    { value: String(c.id), label: `${c.name} (whole main area)` },
    ...territories
      .filter((t) => t.parent_id === c.id)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => ({ value: String(t.id), label: `${c.name} › ${t.name}` })),
  ]);
}

/**
 * Two-step area picker: the city first, then (only if that city has sub-areas) one of them.
 * The saved value is the sub-area when one is picked, otherwise the city.
 */
function AreaPicker({ territories, value, onChange }: { territories: AreaOpt[]; value: string; onChange: (id: string) => void }) {
  const byId = new Map(territories.map((t) => [String(t.id), t]));
  const cur = byId.get(value);
  const cityId = cur ? String(cur.parent_id ?? cur.id) : "";
  const subId = cur?.parent_id ? value : "";
  const cities = territories.filter((t) => !t.parent_id).sort((a, b) => a.name.localeCompare(b.name));
  const subs = cityId ? territories.filter((t) => String(t.parent_id) === cityId).sort((a, b) => a.name.localeCompare(b.name)) : [];
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <select className="input" aria-label="Main area" value={cityId} onChange={(e) => onChange(e.target.value)}>
        <option value="">{cities.length ? "Pick a main area…" : "No main areas yet"}</option>
        {cities.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      {subs.length > 0 ? (
        <select className="input duration-200 animate-in fade-in-0 slide-in-from-left-1" aria-label="Sub-area" value={subId} onChange={(e) => onChange(e.target.value || cityId)}>
          <option value="">Whole main area (no sub-area)</option>
          {subs.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      ) : (
        <div className="flex items-center rounded-lg border border-dashed px-3 text-xs text-muted-foreground">
          {cityId ? "This main area has no sub-areas" : "Sub-area: pick a main area first"}
        </div>
      )}
    </div>
  );
}
