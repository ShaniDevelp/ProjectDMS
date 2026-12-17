import "server-only";
import { HEADER_FIELDS_ON } from "@/lib/features";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { docFields, docLayouts } from "@/db/schema";
import {
  BUILTIN_COLS,
  cleanValue,
  cleanValues,
  defaultValue,
  FIELD_DOC_KINDS,
  fieldColKey,
  HEADER_VARS,
  isFieldDocKind,
  keyFromLabel,
  LINE_VARS,
  RESERVED_KEYS,
  resolveColumns,
  ROLE_TYPES,
  TEMPLATES,
  type CustomValues,
  type DocField,
  type DocLayout,
  type FieldDocKind,
  type FieldDraft,
  type LayoutCol,
} from "@/lib/doc-fields";
import { checkFormula } from "@/lib/formula";
import { DomainError } from "./util";

type Row = typeof docFields.$inferSelect;
const toField = (r: Row): DocField => ({
  id: r.id,
  key: r.key,
  label: r.label,
  docKinds: r.docKinds.filter(isFieldDocKind),
  scope: r.scope,
  type: r.type as DocField["type"],
  role: r.role as DocField["role"],
  config: r.config ?? {},
  required: r.required,
  active: r.active,
});

/** Every custom field of the business (archived ones too: old documents still show them). */
export async function allFields(): Promise<DocField[]> {
  return (await db.select().from(docFields).orderBy(asc(docFields.id))).map(toField);
}

/** Active fields of one document type. */
export async function fieldsOf(kind: string, scope?: "line" | "header") {
  return (await allFields()).filter((f) => f.active && (f.docKinds as string[]).includes(kind) && (!scope || f.scope === scope) && (HEADER_FIELDS_ON || f.scope !== "header"));
}

export async function layoutOf(kind: FieldDocKind): Promise<DocLayout | null> {
  const [r] = await db.select().from(docLayouts).where(eq(docLayouts.docKind, kind));
  return r?.layout ?? null;
}

export async function allLayouts(): Promise<Partial<Record<FieldDocKind, DocLayout>>> {
  const rows = await db.select().from(docLayouts);
  return Object.fromEntries(rows.filter((r) => isFieldDocKind(r.docKind)).map((r) => [r.docKind, r.layout]));
}

/** What the forms / views / prints of a document need: its fields (active + archived for history) and layout. */
export async function docSetup(kind: string) {
  if (!isFieldDocKind(kind)) return { fields: [] as DocField[], layout: null as DocLayout | null };
  const [fields, layout] = await Promise.all([allFields(), layoutOf(kind)]);
  return { fields: fields.filter((f) => (f.docKinds as string[]).includes(kind)), layout };
}

// ───────────────────────── values on save ─────────────────────────

const domain = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (e) {
    throw new DomainError(e instanceof Error ? e.message : "Invalid value");
  }
};

/**
 * Values to save for a line / header: what was sent, checked against the field types. A field that was not sent at
 * all gets its default (new documents, rep orders). `carried` = values from the source document (order → invoice):
 * used for fields not sent.
 */
export function valuesFor(fields: DocField[], raw: unknown, opts: { carried?: CustomValues | null; required?: boolean; customerType?: string | null } = {}): CustomValues {
  const sent = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  const merged: Record<string, unknown> = {};
  for (const f of fields) {
    const k = String(f.id);
    if (sent && k in sent) merged[k] = sent[k];
    else if (opts.carried && k in opts.carried) merged[k] = opts.carried[k];
    else merged[k] = defaultValue(f);
  }
  return domain(() => cleanValues(fields, merged, { required: opts.required, customerType: opts.customerType }));
}

// ───────────────────────── setting up fields ─────────────────────────

const fieldInput = z.object({
  id: z.coerce.number().int().positive().optional().nullable(),
  label: z.string().trim().min(1, "Enter a column name").max(40, "Keep the name under 40 characters"),
  key: z.string().trim().optional().nullable(),
  docKinds: z.array(z.enum(FIELD_DOC_KINDS)).min(1, "Pick at least one document"),
  scope: z.enum(["header", "line"]),
  type: z.string(),
  role: z.string(),
  config: z
    .object({
      decimals: z.coerce.number().int().min(0).max(4).optional(),
      options: z.array(z.string().trim().min(1)).optional(),
      base: z.enum(["gross", "net", "net_tax"]).optional(),
      per: z.enum(["piece", "line"]).optional(),
      default: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
      formula: z.string().optional(),
      customerTypes: z.array(z.string().trim().min(1)).optional(),
    })
    .default({}),
  required: z.coerce.boolean().default(false),
});

/** Is a field's value / amount on any saved document? */
export async function fieldUsed(id: number): Promise<boolean> {
  const k = String(id);
  const r = await db.execute(sql`SELECT EXISTS (
      SELECT 1 FROM so_lines WHERE custom ? ${k} UNION ALL SELECT 1 FROM invoice_lines WHERE custom ? ${k}
      UNION ALL SELECT 1 FROM po_lines WHERE custom ? ${k} UNION ALL SELECT 1 FROM grn_lines WHERE custom ? ${k}
      UNION ALL SELECT 1 FROM bill_lines WHERE custom ? ${k} UNION ALL SELECT 1 FROM sales_orders WHERE custom ? ${k}
      UNION ALL SELECT 1 FROM sales_invoices WHERE custom ? ${k} UNION ALL SELECT 1 FROM purchase_orders WHERE custom ? ${k}
      UNION ALL SELECT 1 FROM grns WHERE custom ? ${k} UNION ALL SELECT 1 FROM purchase_bills WHERE custom ? ${k}
      UNION ALL SELECT 1 FROM so_lines WHERE charges @> ${JSON.stringify([{ id }])}::jsonb
      UNION ALL SELECT 1 FROM invoice_lines WHERE charges @> ${JSON.stringify([{ id }])}::jsonb
      UNION ALL SELECT 1 FROM po_lines WHERE charges @> ${JSON.stringify([{ id }])}::jsonb
      UNION ALL SELECT 1 FROM grn_lines WHERE charges @> ${JSON.stringify([{ id }])}::jsonb
      UNION ALL SELECT 1 FROM bill_lines WHERE charges @> ${JSON.stringify([{ id }])}::jsonb
    ) AS used`);
  return Boolean(r.rows[0]?.used);
}

/** Add or change a custom column. Type / role / where it applies can only change while no document uses it. */
export async function saveField(input: unknown): Promise<DocField> {
  const v = fieldInput.parse(input);
  const fields = await allFields();
  const old = v.id ? fields.find((f) => f.id === v.id) : undefined;
  if (v.id && !old) throw new DomainError("That column no longer exists");
  if (v.scope === "header" && !HEADER_FIELDS_ON && old?.scope !== "header") throw new DomainError("Only item columns can be added");
  const types = ROLE_TYPES[v.scope][v.role as keyof (typeof ROLE_TYPES)["line"]];
  if (!types) throw new DomainError("Pick what the column does");
  if (!types.includes(v.type as never)) throw new DomainError("That type doesn’t fit what the column does");
  if (old && (old.type !== v.type || old.role !== v.role || old.scope !== v.scope) && (await fieldUsed(old.id))) {
    throw new DomainError("This column is already used on documents: its type and what it does can’t change. Archive it and add a new one.");
  }
  const key = old?.key ?? (v.key?.trim() ? keyFromLabel(v.key) : keyFromLabel(v.label));
  let unique = key;
  for (let i = 2; !old && (fields.some((f) => f.key === unique) || RESERVED_KEYS.has(unique)); i++) unique = `${key}_${i}`;

  const config = { ...v.config };
  if (v.type === "select") {
    config.options = [...new Set(config.options ?? [])];
    if (!config.options.length) throw new DomainError("Add at least one choice to the list");
  } else delete config.options;
  if (v.type !== "decimal") delete config.decimals;
  if (v.type === "formula") {
    const known = [...(v.scope === "line" ? LINE_VARS : HEADER_VARS), ...fields.filter((f) => f.scope === v.scope && f.id !== old?.id && f.active).map((f) => f.key)];
    const err = checkFormula(config.formula ?? "", known);
    if (err) throw new DomainError(err);
    delete config.default;
  } else delete config.formula;
  if (v.type !== "percent") delete config.base;
  if (!(v.type === "money" && v.scope === "line" && v.role !== "info")) delete config.per;
  else config.per ??= "piece";
  if (v.type === "percent" && v.role !== "info") config.base ??= "net";
  if (!v.docKinds.some((k) => k === "sales_order" || k === "sales_invoice")) delete config.customerTypes;
  const draft: DocField = { id: old?.id ?? 0, key: unique, label: v.label, docKinds: v.docKinds, scope: v.scope, type: v.type as DocField["type"], role: v.role as DocField["role"], config, required: v.required, active: old?.active ?? true };
  if (config.default !== undefined && config.default !== null && config.default !== "") config.default = (() => {
    try {
      return cleanValue(draft, config.default);
    } catch (e) {
      throw new DomainError(`Default value: ${e instanceof Error ? e.message.replace(/^[^:]+: /, "") : "invalid"}`);
    }
  })();

  const values = { key: unique, label: v.label, docKinds: v.docKinds, scope: v.scope, type: v.type, role: v.role, config, required: v.required };
  const [row] = old
    ? await db.update(docFields).set(values).where(eq(docFields.id, old.id)).returning()
    : await db.insert(docFields).values(values).returning();
  return toField(row);
}

export async function setFieldActive(id: number, active: boolean) {
  await db.update(docFields).set({ active }).where(eq(docFields.id, id));
}

/** Delete a column nobody has used yet; a used one can only be archived. */
export async function deleteField(id: number) {
  if (await fieldUsed(id)) throw new DomainError("This column is used on documents. Archive it instead.");
  await db.delete(docFields).where(eq(docFields.id, id));
  // Drop it from saved layouts too.
  const layouts = await allLayouts();
  for (const [kind, l] of Object.entries(layouts)) {
    const drop = (cs: LayoutCol[]) => cs.filter((c) => c.key !== fieldColKey(id));
    await saveLayoutRow(kind as FieldDocKind, { screen: drop(l!.screen), print: drop(l!.print) });
  }
}

// ───────────────────────── layouts ─────────────────────────

const layoutInput = z.object({
  screen: z.array(z.object({ key: z.string(), label: z.string().trim().max(40).optional(), show: z.boolean() })),
  print: z.array(z.object({ key: z.string(), label: z.string().trim().max(40).optional(), show: z.boolean() })),
});

async function saveLayoutRow(kind: FieldDocKind, layout: DocLayout) {
  await db
    .insert(docLayouts)
    .values({ docKind: kind, layout })
    .onConflictDoUpdate({ target: [docLayouts.distributorId, docLayouts.docKind], set: { layout, updatedAt: new Date() } });
}

/** Save the column order / names / visibility of a document type. Locked columns stay shown. */
export async function saveLayout(kind: string, input: unknown) {
  if (!isFieldDocKind(kind)) throw new DomainError("Unknown document");
  const v = layoutInput.parse(input);
  const fields = await allFields();
  const clean = (mode: "screen" | "print", cols: LayoutCol[]): LayoutCol[] => {
    const known = new Map(resolveColumns(kind, mode, null, fields).map((c) => [c.key, c]));
    return cols
      .filter((c) => known.has(c.key))
      .map((c) => {
        const k = known.get(c.key)!;
        const label = c.label?.trim() && c.label.trim() !== (k.builtin?.label ?? k.field?.label) ? c.label.trim() : undefined;
        return { key: c.key, ...(label ? { label } : {}), show: k.builtin?.lock ? true : c.show };
      });
  };
  await saveLayoutRow(kind, { screen: clean("screen", v.screen), print: clean("print", v.print) });
}

export async function resetLayout(kind: string) {
  if (!isFieldDocKind(kind)) throw new DomainError("Unknown document");
  await db.delete(docLayouts).where(eq(docLayouts.docKind, kind));
}

// ───────────────────────── templates, export / import ─────────────────────────

async function addDrafts(drafts: FieldDraft[]): Promise<Map<string, number>> {
  const ids = new Map<string, number>();
  const have = await allFields();
  for (const d of drafts) {
    const same = have.find((f) => f.key === d.key);
    if (same) {
      ids.set(d.key, same.id);
      continue;
    }
    const f = await saveField({ ...d, key: d.key });
    ids.set(d.key, f.id);
    have.push(f);
  }
  return ids;
}

/** Add a ready-made set of columns (skips the ones already there) and hide what that kind of business doesn't use. */
export async function applyTemplate(name: string) {
  const t = TEMPLATES[name as keyof typeof TEMPLATES];
  if (!t) throw new DomainError("Unknown template");
  await addDrafts(t.fields.filter((f) => HEADER_FIELDS_ON || f.scope !== "header"));
  for (const [kind, keys] of Object.entries(t.hide ?? {})) {
    const k = kind as FieldDocKind;
    const fields = await allFields();
    const saved = await layoutOf(k);
    const now = (mode: "screen" | "print") => resolveColumns(k, mode, saved, fields).map((c) => ({ key: c.key, label: c.label, show: keys!.includes(c.key) ? false : c.show }));
    await saveLayout(k, { screen: now("screen"), print: now("print") });
  }
}

export type ColumnsExport = { version: 1; fields: (FieldDraft & { active: boolean })[]; layouts: Partial<Record<FieldDocKind, DocLayout>> };

/** Everything about the columns of this business, to copy into another one. Fields are named by key. */
export async function exportColumns(): Promise<ColumnsExport> {
  const [fields, layouts] = await Promise.all([allFields(), allLayouts()]);
  const keyOf = new Map(fields.map((f) => [fieldColKey(f.id), `key:${f.key}`]));
  const rename = (cs: LayoutCol[]) => cs.map((c) => ({ ...c, key: keyOf.get(c.key) ?? c.key }));
  return {
    version: 1,
    fields: fields.map((f) => ({ key: f.key, label: f.label, docKinds: f.docKinds, scope: f.scope, type: f.type, role: f.role, config: f.config, required: f.required, active: f.active })),
    layouts: Object.fromEntries(Object.entries(layouts).map(([k, l]) => [k, { screen: rename(l!.screen), print: rename(l!.print) }])),
  };
}

/** Copy columns from an export: missing fields are added (by key), layouts are replaced. */
export async function importColumns(input: unknown) {
  const data = input as Partial<ColumnsExport>;
  if (!data || data.version !== 1 || !Array.isArray(data.fields)) throw new DomainError("That file is not a columns export");
  const ids = await addDrafts(data.fields.filter((f) => HEADER_FIELDS_ON || f.scope !== "header").map((f) => ({ key: f.key, label: f.label, docKinds: f.docKinds, scope: f.scope, type: f.type, role: f.role, config: f.config ?? {}, required: !!f.required })));
  for (const [kind, l] of Object.entries(data.layouts ?? {})) {
    if (!isFieldDocKind(kind) || !l) continue;
    const back = (cs: LayoutCol[]) => (cs ?? []).map((c) => (c.key.startsWith("key:") && ids.has(c.key.slice(4)) ? { ...c, key: fieldColKey(ids.get(c.key.slice(4))!) } : c));
    await saveLayout(kind, { screen: back(l.screen), print: back(l.print) });
  }
}

export { BUILTIN_COLS };
