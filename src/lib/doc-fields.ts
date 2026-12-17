/**
 * Configurable document columns, shared by the forms, the server (what is saved) and the prints, so they always agree.
 *
 * Two parts:
 *  - Layout: per document type, the order / names / visibility of the built-in columns and the custom ones,
 *    once for the screen and once for the paper print.
 *  - Custom fields (`doc_fields`): a column a business adds itself. Its TYPE says what can be typed in it,
 *    its ROLE says what it does to the money:
 *      info        nothing, shown and printed
 *      discount    lowers the line (or the document) amount
 *      tax         adds a % (or a calculated amount) on a chosen base
 *      charge      adds an amount (freight, loading…)
 *      free_qty    extra free pieces: go into stock / leave stock like the built-in free / bonus pieces
 *      commission  worked out and kept for the salesperson report, the customer's total does not change
 *
 * Line money, in this order (no custom fields = exactly the old built-in sums):
 *   gross   = qty × rate
 *   value   = after the built-in discount, then each custom discount
 *   tax     = built-in sale tax on value, then each custom tax on its base
 *   awh     = built-in AWH on value + taxes
 *   charges = each custom charge
 *   amount  = value + taxes + awh + charges        (commission is worked out on its base, not added)
 * What each custom money column came to is saved with the line (`charges` snapshot), so later changes to a column
 * never change an old document.
 */
import { evalFormula } from "./formula";
import { HEADER_FIELDS_ON } from "./features";

export const FIELD_DOC_KINDS = ["sales_order", "sales_invoice", "purchase_order", "grn", "purchase_bill"] as const;
export type FieldDocKind = (typeof FIELD_DOC_KINDS)[number];
export const isFieldDocKind = (k: string): k is FieldDocKind => (FIELD_DOC_KINDS as readonly string[]).includes(k);
export const FIELD_DOC_LABEL: Record<FieldDocKind, string> = {
  sales_order: "Sales Order",
  sales_invoice: "Sales Invoice",
  purchase_order: "Purchase Order",
  grn: "Goods Receipt",
  purchase_bill: "Purchase Bill",
};
export const isSalesKind = (k: string) => k === "sales_order" || k === "sales_invoice";

export const FIELD_TYPES = {
  text: "Text",
  int: "Whole number",
  decimal: "Decimal",
  percent: "Percent",
  money: "Money",
  bool: "Yes / No",
  date: "Date",
  select: "List",
  formula: "Formula",
} as const;
export type FieldType = keyof typeof FIELD_TYPES;
export const isFieldType = (t: string): t is FieldType => t in FIELD_TYPES;

export const FIELD_ROLES = {
  info: "Information",
  discount: "Discount",
  tax: "Tax",
  charge: "Extra charge",
  free_qty: "Free qty",
  commission: "Commission",
} as const;
export type FieldRole = keyof typeof FIELD_ROLES;
export const isFieldRole = (r: string): r is FieldRole => r in FIELD_ROLES;

/** Types a role can have, on lines and on the document header. */
export const ROLE_TYPES: Record<"line" | "header", Record<FieldRole, FieldType[]>> = {
  line: {
    info: ["text", "int", "decimal", "percent", "money", "bool", "date", "select", "formula"],
    discount: ["percent", "money", "formula"],
    tax: ["percent", "money", "formula"],
    charge: ["money", "percent", "formula"],
    free_qty: ["int"],
    commission: ["percent", "money", "formula"],
  },
  header: {
    info: ["text", "int", "decimal", "percent", "money", "bool", "date", "select", "formula"],
    discount: ["percent", "money", "formula"],
    tax: ["percent", "money", "formula"],
    charge: ["money", "percent", "formula"],
    free_qty: [],
    commission: [],
  },
};
export const MONEY_ROLES: FieldRole[] = ["discount", "tax", "charge", "commission"];

export const BASES = { gross: "Gross (qty × rate)", net: "After discounts", net_tax: "After discounts + taxes" } as const;
export type FieldBase = keyof typeof BASES;

export type FieldConfig = {
  /** decimal: places (0–4). */
  decimals?: number;
  /** select: the choices. */
  options?: string[];
  /** percent money roles: what the % is taken of. */
  base?: FieldBase;
  /** money (Rs) on a line: per piece or once for the line. */
  per?: "piece" | "line";
  default?: string | number | boolean | null;
  formula?: string;
  /** Sales only: apply only for customers of these types (empty = everyone). */
  customerTypes?: string[];
};

export type DocField = {
  id: number;
  /** Name used in formulas (letters, digits, _). */
  key: string;
  label: string;
  docKinds: FieldDocKind[];
  scope: "header" | "line";
  type: FieldType;
  role: FieldRole;
  config: FieldConfig;
  required: boolean;
  active: boolean;
};

/** Values of custom fields on a line / header, by field id. */
export type CustomValues = Record<string, string | number | boolean | null>;

/** What one custom money column came to (saved with the document). */
export type ChargeSnap = { id: number; label: string; role: FieldRole; pct: number | null; amount: number };

// ───────────────────────── layout ─────────────────────────

export type LayoutCol = { key: string; label?: string; show: boolean };
export type DocLayout = { screen: LayoutCol[]; print: LayoutCol[] };
export type LayoutMode = keyof DocLayout;

/** A built-in column. `lock`: "fixed" = can't move or hide (only rename), "shown" = can move, can't hide. */
export type BuiltinCol = { key: string; label: string; lock?: "fixed" | "shown"; end?: boolean };

const B = (key: string, label: string, lock?: BuiltinCol["lock"], end?: boolean): BuiltinCol => ({ key, label, lock, end });

const SALES_SCREEN = [B("item", "Item", "fixed"), B("ctn", "Ctn", "shown"), B("pcs", "Pcs", "shown"), B("batch", "Batch No."), B("expiry", "Expiry Date"), B("bonus", "Bonus"), B("rate", "T.P / pc", "shown"), B("disc", "Disc %"), B("net_rate", "Net Rate"), B("tax", "Sale Tax %"), B("awh", "AWH Tax %"), B("qty", "Total Stock", "shown"), B("amount", "Net Amount", "fixed", true)];
const PO_SCREEN = [B("item", "Item", "fixed"), B("ctn", "Ctn", "shown"), B("pcs", "Pcs", "shown"), B("free", "Free"), B("disc", "Disc %"), B("rejected", "Rejected pcs"), B("rate", "Buying rate / pc", "shown"), B("batch", "Batch / Expiry"), B("qty", "Qty", "shown"), B("amount", "Amount", "fixed", true)];

/** Built-in columns of each document, in their default order (screen, and paper where there is a print). */
export const BUILTIN_COLS: Record<FieldDocKind, { screen: BuiltinCol[]; print: BuiltinCol[] }> = {
  sales_order: { screen: SALES_SCREEN, print: [] },
  sales_invoice: {
    screen: SALES_SCREEN,
    print: [B("sr", "Sr.NO", "fixed"), B("item", "Item Name", "fixed"), B("batch", "Batch No."), B("expiry", "Expiry Date"), B("quantity", "Quantity"), B("rate", "T.P"), B("bonus", "Bonus"), B("net_rate", "Net Rate"), B("qty", "Total Stock"), B("disc", "Disc %"), B("tax", "Sale Tax"), B("awh", "AWH Tax"), B("amount", "Net Amount", "fixed", true)],
  },
  purchase_order: { screen: PO_SCREEN, print: [] },
  grn: {
    screen: PO_SCREEN.map((c) => (c.key === "rate" ? B("rate", "Buying rate / pc", "shown") : c)),
    print: [B("sr", "Sr.NO", "fixed"), B("item", "Item Name", "fixed"), B("batch", "Batch No."), B("expiry", "Expiry Date"), B("received", "Received"), B("free", "Free"), B("rejected", "Rejected"), B("rate", "Rate / pc"), B("disc", "Disc %"), B("amount", "Amount", "fixed", true)],
  },
  purchase_bill: { screen: [B("item", "Item", "fixed"), B("ctn", "Ctn", "shown"), B("pcs", "Pcs", "shown"), B("disc", "Disc %"), B("rate", "Rate / pc", "shown"), B("qty", "Qty", "shown"), B("amount", "Amount", "fixed", true)], print: [] },
};

export const hasPrintLayout = (k: FieldDocKind) => BUILTIN_COLS[k].print.length > 0;
export const fieldColKey = (id: number) => `f:${id}`;

export type ResolvedCol = { key: string; label: string; show: boolean; builtin?: BuiltinCol; field?: DocField };

/**
 * The columns of a document in order, built-in and custom (line fields of this document type), with names and
 * visibility from the saved layout. Fixed columns keep their place; anything not in the saved layout is added in
 * its default place (new built-ins) or at the end (new custom fields), shown.
 */
export function resolveColumns(kind: FieldDocKind, mode: LayoutMode, saved: DocLayout | null | undefined, fields: DocField[]): ResolvedCol[] {
  const builtins = BUILTIN_COLS[kind][mode];
  if (!builtins.length) return [];
  const custom = fields.filter((f) => f.active && f.scope === "line" && f.docKinds.includes(kind));
  const savedCols = saved?.[mode] ?? [];
  const savedBy = new Map(savedCols.map((c) => [c.key, c]));
  const all = new Map<string, Omit<ResolvedCol, "show" | "label"> & { defLabel: string }>();
  for (const b of builtins) all.set(b.key, { key: b.key, builtin: b, defLabel: b.label });
  for (const f of custom) all.set(fieldColKey(f.id), { key: fieldColKey(f.id), field: f, defLabel: f.label });

  // Movable middle: saved order first, then anything new.
  const head = builtins.filter((b) => b.lock === "fixed" && !b.end).map((b) => b.key);
  const tail = builtins.filter((b) => b.end).map((b) => b.key);
  const fixed = new Set([...head, ...tail]);
  const middle: string[] = savedCols.map((c) => c.key).filter((k) => all.has(k) && !fixed.has(k));
  const seen = new Set(middle);
  // New built-ins go right after the built-in that comes before them by default.
  builtins.forEach((b, i) => {
    if (fixed.has(b.key) || seen.has(b.key)) return;
    const prev = builtins.slice(0, i).reverse().find((x) => middle.includes(x.key));
    const at = prev ? middle.indexOf(prev.key) + 1 : 0;
    middle.splice(at, 0, b.key);
    seen.add(b.key);
  });
  for (const f of custom) if (!seen.has(fieldColKey(f.id))) middle.push(fieldColKey(f.id));

  return [...head, ...middle, ...tail].map((k) => {
    const c = all.get(k)!;
    const s = savedBy.get(k);
    const lock = c.builtin?.lock;
    const show = lock ? true : s ? s.show : true;
    return { key: k, label: s?.label?.trim() || c.defLabel, show, builtin: c.builtin, field: c.field };
  });
}

/** Header fields of a document type, in id order. */
export const headerFields = (kind: string, fields: DocField[]) =>
  HEADER_FIELDS_ON ? fields.filter((f) => f.active && f.scope === "header" && (f.docKinds as string[]).includes(kind)) : [];
export const lineFields = (kind: string, fields: DocField[]) =>
  fields.filter((f) => f.active && f.scope === "line" && (f.docKinds as string[]).includes(kind));

// ───────────────────────── values ─────────────────────────

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
const num = (v: unknown) => {
  if (typeof v === "boolean") return v ? 1 : 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Does a field count for this customer (sales: limited to some customer types)? */
export function fieldApplies(f: DocField, customerType?: string | null) {
  const only = f.config.customerTypes?.filter(Boolean) ?? [];
  if (!only.length || customerType === undefined) return true;
  return !!customerType && only.some((t) => t.toLowerCase() === customerType.toLowerCase());
}

/** The field's starting value on a new line / document. */
export function defaultValue(f: DocField): CustomValues[string] {
  const d = f.config.default;
  if (d === undefined || d === null || d === "") return f.type === "bool" ? false : null;
  return d;
}

/** Turn what was typed into the stored value, or throw a message. Formula fields are worked out, not typed. */
export function cleanValue(f: DocField, raw: unknown): CustomValues[string] {
  if (f.type === "formula") return null;
  if (raw === undefined || raw === null || raw === "") return f.type === "bool" ? false : null;
  const bad = (why: string) => {
    throw new Error(`${f.label}: ${why}`);
  };
  switch (f.type) {
    case "text": {
      const s = String(raw).trim();
      if (s.length > 200) bad("keep it under 200 characters");
      return s || null;
    }
    case "bool":
      return raw === true || raw === "true" || raw === "1" || raw === 1 || raw === "on";
    case "date": {
      const s = String(raw);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) bad("enter a date");
      return s;
    }
    case "select": {
      const s = String(raw);
      if (!(f.config.options ?? []).includes(s)) bad("pick one of the list");
      return s;
    }
    default: {
      const n = Number(raw);
      if (!Number.isFinite(n)) bad("enter a number");
      if (f.type === "int" && !Number.isInteger(n)) bad("enter a whole number");
      if (f.type === "percent" && (n < 0 || n > 100)) bad("enter a % from 0 to 100");
      if ((f.type === "money" || f.type === "int") && n < 0 && f.role !== "info") bad("can’t be negative");
      if (f.type === "decimal") return Number(n.toFixed(Math.max(0, Math.min(4, f.config.decimals ?? 2))));
      if (f.type === "money") return round2(n);
      return n;
    }
  }
}

/** Clean a whole set of values (only the given fields are kept). `required`: also check the required ones. */
export function cleanValues(fields: DocField[], raw: unknown, opts: { required?: boolean; customerType?: string | null } = {}): CustomValues {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: CustomValues = {};
  for (const f of fields) {
    if (f.type === "formula") continue;
    const v = cleanValue(f, src[String(f.id)]);
    if (v !== null && v !== undefined) out[String(f.id)] = v;
    if (opts.required && f.required && fieldApplies(f, opts.customerType) && f.type !== "bool" && (v === null || v === "")) {
      throw new Error(`${f.label} is required`);
    }
  }
  return out;
}

/** Shown value of a field ("Yes", "12.50", "5%", …). */
export function fmtValue(f: Pick<DocField, "type" | "config">, v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  switch (f.type) {
    case "bool":
      return v === true || v === "true" ? "Yes" : "No";
    case "percent":
      return `${num(v)}%`;
    case "money":
      return num(v).toLocaleString("en-PK", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    case "decimal":
      return num(v).toFixed(Math.max(0, Math.min(4, f.config.decimals ?? 2)));
    case "formula":
      return num(v).toLocaleString("en-PK", { maximumFractionDigits: 2 });
    case "date": {
      const [y, m, d] = String(v).split("-");
      return d ? `${d}-${m}-${y.slice(2)}` : String(v);
    }
    default:
      return String(v);
  }
}

/** Extra free pieces from "Free qty" columns (go into stock with the built-in free / bonus pieces). */
export const extraFree = (fields: DocField[], values: CustomValues | null | undefined, customerType?: string | null) =>
  fields.filter((f) => f.role === "free_qty" && fieldApplies(f, customerType)).reduce((s, f) => s + Math.max(0, Math.floor(num(values?.[String(f.id)]))), 0);

// ───────────────────────── line money ─────────────────────────

export const LINE_VARS = ["qty", "bonus", "rate", "gross", "net", "tax", "amount"];
export const HEADER_VARS = ["subtotal", "qty", "total"];

export type LineInput = {
  /** Paid pieces. */
  qty: number;
  /** Rate per piece (sales: the T.P). */
  rate: number;
  discPct?: number;
  taxPct?: number;
  awhPct?: number;
  bonus?: number;
  /** Sales round the net rate to 4 places like the paper invoices; purchases round the line. */
  sales: boolean;
};

export type LineCalc = {
  gross: number;
  netRate: number;
  /** Built-in discount. */
  discount: number;
  /** After all discounts. */
  value: number;
  /** Built-in sale tax. */
  tax: number;
  awh: number;
  /** Custom money columns (discount / tax / charge / commission). */
  customs: ChargeSnap[];
  /** Values with formula columns filled in. */
  values: CustomValues;
  commission: number;
  amount: number;
  /** amount ÷ qty. */
  rate: number;
};

/**
 * Work out a line. `fields` = the line fields of this document; `values` = what was typed.
 * `fixed` = a saved snapshot: its amounts are used as they are (prints of old documents).
 */
export function calcLine(input: LineInput, fields: DocField[], values: CustomValues | null | undefined, opts: { customerType?: string | null; fixed?: ChargeSnap[] } = {}): LineCalc {
  const q = Math.max(0, input.qty || 0);
  const rate = input.rate || 0;
  const d = input.discPct || 0;
  const gross = round2(q * rate);
  const netRate = round4(rate * (1 - d / 100));
  let value = input.sales ? round2(q * netRate) : round2(q * rate * (1 - d / 100));
  const discount = round2(gross - value);
  const vals: CustomValues = { ...(values ?? {}) };
  const fixedBy = new Map((opts.fixed ?? []).map((c) => [c.id, c]));
  // A saved document: exactly the columns it was saved with (archived ones too), at their saved amounts.
  const active = opts.fixed ? fields.filter((f) => fixedBy.has(f.id) || (f.role === "info" && f.type === "formula")) : fields.filter((f) => f.active !== false && fieldApplies(f, opts.customerType));
  const customs: ChargeSnap[] = [];
  const vars: Record<string, number> = { qty: q, bonus: input.bonus || 0, rate, gross, net: value, tax: 0, amount: value };
  for (const f of active) if (f.type !== "formula") vars[f.key.toLowerCase()] = num(vals[String(f.id)]);

  let taxes = 0;
  let awh = 0;
  let charges = 0;
  let commission = 0;
  const baseOf = (f: DocField) => (f.config.base === "gross" ? gross : f.config.base === "net_tax" ? round2(value + taxes + awh) : value);
  const money = (f: DocField): { pct: number | null; amount: number } => {
    const fx = fixedBy.get(f.id);
    if (fx) return { pct: fx.pct, amount: fx.amount };
    if (f.type === "formula") return { pct: null, amount: round2(evalFormula(f.config.formula ?? "", vars)) };
    const v = num(vals[String(f.id)]);
    if (f.type === "percent") return { pct: v, amount: round2((baseOf(f) * v) / 100) };
    return { pct: null, amount: round2(f.config.per === "line" ? v : v * q) };
  };
  const step = (f: DocField) => {
    const r = money(f);
    customs.push({ id: f.id, label: f.label, role: f.role, pct: r.pct, amount: r.amount });
    vars[f.key.toLowerCase()] = r.amount;
    return r.amount;
  };
  const sync = () => {
    vars.net = value;
    vars.tax = round2(taxes + awh);
    vars.amount = round2(value + taxes + awh + charges);
  };

  for (const f of active.filter((x) => x.role === "discount")) {
    value = round2(value - Math.min(Math.max(0, step(f)), value));
    sync();
  }
  const tax = input.sales ? round2((value * (input.taxPct || 0)) / 100) : 0;
  taxes = tax;
  sync();
  for (const f of active.filter((x) => x.role === "tax")) {
    taxes = round2(taxes + step(f));
    sync();
  }
  awh = input.sales ? round2(((value + taxes) * (input.awhPct || 0)) / 100) : 0;
  sync();
  for (const f of active.filter((x) => x.role === "charge")) {
    charges = round2(charges + step(f));
    sync();
  }
  for (const f of active.filter((x) => x.role === "commission")) commission = round2(commission + step(f));
  const amount = round2(value + taxes + awh + charges);
  vars.amount = amount;
  for (const f of active.filter((x) => x.type === "formula" && (x.role === "info" || x.role === "free_qty"))) {
    const v = round2(evalFormula(f.config.formula ?? "", vars));
    vals[String(f.id)] = v;
    vars[f.key.toLowerCase()] = v;
  }
  for (const c of customs) if (fields.find((f) => f.id === c.id)?.type === "formula") vals[String(c.id)] = c.amount;

  return {
    gross,
    netRate,
    discount,
    value,
    tax,
    awh,
    customs,
    values: vals,
    commission,
    amount,
    rate: q ? round4(amount / q) : netRate,
  };
}

export type HeaderCalc = { subtotal: number; customs: ChargeSnap[]; values: CustomValues; total: number };

/** Document-level columns on the sum of the lines: discounts lower it, taxes and charges add to it. */
export function calcHeader(subtotal: number, qty: number, fields: DocField[], values: CustomValues | null | undefined, opts: { customerType?: string | null; fixed?: ChargeSnap[] } = {}): HeaderCalc {
  const vals: CustomValues = { ...(values ?? {}) };
  const fixedBy = new Map((opts.fixed ?? []).map((c) => [c.id, c]));
  const active = opts.fixed ? fields.filter((f) => fixedBy.has(f.id) || (f.role === "info" && f.type === "formula")) : fields.filter((f) => f.active !== false && fieldApplies(f, opts.customerType));
  let total = round2(subtotal);
  const vars: Record<string, number> = { subtotal: total, qty, total };
  for (const f of active) if (f.type !== "formula") vars[f.key.toLowerCase()] = num(vals[String(f.id)]);
  const customs: ChargeSnap[] = [];
  for (const role of ["discount", "tax", "charge"] as const) {
    for (const f of active.filter((x) => x.role === role)) {
      const fx = fixedBy.get(f.id);
      const v = num(vals[String(f.id)]);
      const r = fx
        ? { pct: fx.pct, amount: fx.amount }
        : f.type === "formula"
          ? { pct: null, amount: round2(evalFormula(f.config.formula ?? "", vars)) }
          : f.type === "percent"
            ? { pct: v, amount: round2(((f.config.base === "net_tax" ? total : subtotal) * v) / 100) }
            : { pct: null, amount: round2(v) };
      const amount = role === "discount" ? Math.min(Math.max(0, r.amount), total) : r.amount;
      customs.push({ id: f.id, label: f.label, role, pct: r.pct, amount });
      if (f.type === "formula") vals[String(f.id)] = amount;
      total = round2(role === "discount" ? total - amount : total + amount);
      vars[f.key.toLowerCase()] = amount;
      vars.total = total;
    }
  }
  for (const f of active.filter((x) => x.type === "formula" && x.role === "info")) {
    const v = round2(evalFormula(f.config.formula ?? "", vars));
    vals[String(f.id)] = v;
    vars[f.key.toLowerCase()] = v;
  }
  return { subtotal: round2(subtotal), customs, values: vals, total };
}

/** Make a formula-safe name from a label: "Further Tax %" → "further_tax". */
export const keyFromLabel = (label: string) =>
  label
    .toLowerCase()
    .replace(/%/g, " pct ")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "f_$1")
    .slice(0, 40) || "field";

export const RESERVED_KEYS = new Set([...LINE_VARS, ...HEADER_VARS, "min", "max", "round", "abs", "if"]);

// ───────────────────────── templates ─────────────────────────

export type FieldDraft = Omit<DocField, "id" | "active">;
export type Template = { name: string; fields: FieldDraft[]; hide?: Partial<Record<FieldDocKind, string[]>> };

const SALES: FieldDocKind[] = ["sales_order", "sales_invoice"];
const BUY: FieldDocKind[] = ["purchase_order", "grn", "purchase_bill"];

export const TEMPLATES: Record<"pharma" | "fmcg", Template> = {
  pharma: {
    name: "Pharma distributor",
    fields: [
      { key: "further_tax", label: "Further Tax %", docKinds: SALES, scope: "line", type: "percent", role: "tax", config: { base: "net", default: 0 }, required: false },
      { key: "dist_disc", label: "Dist. Disc %", docKinds: [...SALES, ...BUY], scope: "line", type: "percent", role: "discount", config: { base: "net", default: 0 }, required: false },
      { key: "mfg_date", label: "Mfg Date", docKinds: ["grn"], scope: "line", type: "date", role: "info", config: {}, required: false },
      { key: "dsl_no", label: "Drug Sale Licence", docKinds: ["sales_invoice"], scope: "header", type: "text", role: "info", config: {}, required: false },
    ],
  },
  fmcg: {
    name: "FMCG distributor",
    fields: [
      { key: "trade_offer", label: "Trade Offer", docKinds: SALES, scope: "line", type: "money", role: "discount", config: { per: "piece", default: 0 }, required: false },
      { key: "scheme_disc", label: "Scheme Disc %", docKinds: SALES, scope: "line", type: "percent", role: "discount", config: { base: "net", default: 0 }, required: false },
      { key: "booker_comm", label: "Booker Comm. %", docKinds: ["sales_invoice"], scope: "line", type: "percent", role: "commission", config: { base: "net", default: 0 }, required: false },
      { key: "freight", label: "Freight", docKinds: ["sales_invoice", "purchase_bill"], scope: "header", type: "money", role: "charge", config: { default: 0 }, required: false },
    ],
    hide: { sales_order: ["batch", "expiry"], sales_invoice: ["batch", "expiry"] },
  },
};
