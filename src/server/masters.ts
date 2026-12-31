import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { customers, items, salespersonTerritories, salespersons, suppliers, territories, USER_ROLES, users, warehouses } from "@/db/schema";
import { normRoles } from "@/lib/roles";
import { DomainError, m, r } from "./util";
import { ensureBatch } from "./stock";

const optText = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));
const optId = z.coerce
  .number()
  .int()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null));

export const itemInput = z.object({
  /** Hidden in the form now: defaults to the item name. */
  code: optText,
  name: z.string().trim().min(1, "Item name is required"),
  genericName: optText,
  /** "" / "other" = Other (no supplier). Left out (salesperson): Other on a new item, unchanged on an edit. */
  supplierId: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === null || v === "" || v === "other" ? null : Number(v)))
    .refine((v) => v === undefined || v === null || (Number.isInteger(v) && v > 0), "Pick a supplier"),
  pcsPerCarton: z.coerce.number().int().min(1).default(1),
  hasBatch: z.coerce.boolean().default(false),
  salesTaxPct: z.coerce.number().min(0, "Sale tax % can’t be negative").max(100, "Sale tax % can’t be more than 100").default(0),
  /** Optional: registers this batch (no stock; stock comes in on a GRN). */
  batchNo: optText,
  expiryDate: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => v || null)
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Expiry date must be YYYY-MM-DD"),
  buyRate: z.coerce.number().min(0).default(0),
  sellRate: z.coerce.number().min(0).default(0),
  reorderLevel: z.coerce.number().int().min(0).default(0),
  active: z.coerce.boolean().default(true),
});

export async function saveItem(input: unknown, id?: number) {
  const { batchNo, expiryDate, ...v } = itemInput.parse(input);
  // Batch fields only count while the item tracks batches.
  if (v.hasBatch && expiryDate && !batchNo) throw new DomainError("Enter the batch no. for this expiry date");
  if (v.supplierId) {
    const [sup] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, v.supplierId));
    if (!sup) throw new DomainError("That supplier no longer exists");
  }
  const row = { ...v, code: v.code || v.name, salesTaxPct: v.salesTaxPct.toFixed(2), buyRate: r(v.buyRate), sellRate: r(v.sellRate) };
  return db.transaction(async (tx) => {
    const saved = id
      ? (await tx.update(items).set(row).where(eq(items.id, id)).returning())[0]
      : (await tx.insert(items).values(row).returning())[0];
    if (saved && v.hasBatch && batchNo) await ensureBatch(tx, saved.id, batchNo, expiryDate);
    return saved;
  });
}

export async function stockPickOptions() {
  const [sup, wh] = await Promise.all([
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).orderBy(asc(suppliers.name)),
    db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses).where(eq(warehouses.active, true)).orderBy(asc(warehouses.name)),
  ]);
  return { suppliers: sup, warehouses: wh };
}

export const warehouseInput = z.object({
  name: z.string().trim().min(1),
  active: z.coerce.boolean().default(true),
});

export async function saveWarehouse(input: unknown, id?: number) {
  const v = { ...warehouseInput.parse(input), kind: "godown" as const };
  if (id) return (await db.update(warehouses).set(v).where(eq(warehouses.id, id)).returning())[0];
  return (await db.insert(warehouses).values(v).returning())[0];
}

export const supplierInput = z.object({
  name: z.string().trim().min(1),
  phone: optText,
  address: optText,
  leadDays: z.coerce.number().int().min(0, "Lead days cannot be negative").max(120).default(3),
});

export async function saveSupplier(input: unknown, id?: number) {
  const v = supplierInput.parse(input);
  if (id) return (await db.update(suppliers).set(v).where(eq(suppliers.id, id)).returning())[0];
  return (await db.insert(suppliers).values(v).returning())[0];
}

/** Areas are two levels: a City, or a Sub-area inside a city. */
export const territoryInput = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    level: z.enum(["city", "area"]).default("city"),
    parentId: optId,
  })
  .refine((v) => v.level === "city" || v.parentId, { message: "Pick the main area this sub-area is in", path: ["parentId"] });

export async function saveTerritory(input: unknown, id?: number) {
  const v = territoryInput.parse(input);
  const parentId = v.level === "city" ? null : v.parentId;
  if (parentId) {
    if (parentId === id) throw new DomainError("An area can't be inside itself.");
    const [city] = await db.select({ id: territories.id }).from(territories).where(and(eq(territories.id, parentId), isNull(territories.parentId)));
    if (!city) throw new DomainError("Sub-areas can only be added inside a main area.");
    if (id) {
      const [child] = await db.select({ id: territories.id }).from(territories).where(eq(territories.parentId, id)).limit(1);
      if (child) throw new DomainError("This main area has sub-areas, so it can't become a sub-area. Move or delete its sub-areas first.");
    }
  }
  const row = { name: v.name, parentId };
  if (id) return (await db.update(territories).set(row).where(eq(territories.id, id)).returning())[0];
  return (await db.insert(territories).values(row).returning())[0];
}

/** "3,7" or [3, 7] → [3, 7]. */
const idList = z.preprocess(
  (v) => [...new Set((Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0))],
  z.array(z.number().int().positive()),
);

/** Employees: anyone who works for the business. Salespeople also get the areas they cover. */
export const salespersonInput = z.object({
  name: z.string().trim().min(1, "Name is required"),
  phone: optText,
  role: z.enum(USER_ROLES).default("salesperson"),
  /** Several roles ("salesperson,delivery" or a list). Wins over `role` when given. */
  roles: z.preprocess(
    (v) => (Array.isArray(v) ? v : typeof v === "string" && v ? v.split(",") : []),
    z.array(z.enum(USER_ROLES, { error: "Unknown role" })),
  ).default([]),
  territoryIds: idList,
  active: z.coerce.boolean().default(true),
});

/** `team`: called from the Team page, which checks the administrator rules itself. */
export async function saveSalesperson(input: unknown, id?: number, opts: { team?: boolean } = {}) {
  const v = salespersonInput.parse(input);
  const roles = normRoles(v.roles.length ? v.roles : [v.role]);
  if (!roles.length) throw new DomainError("Pick a role");
  const areas = roles.includes("salesperson") ? v.territoryIds : [];
  return db.transaction(async (tx) => {
    if (id) {
      // The login follows its employee's roles. Making someone an administrator (or not) is done on the Team page.
      const [login] = await tx.select({ id: users.id, role: users.role }).from(users).where(eq(users.salespersonId, id)).limit(1);
      if (login) {
        if (!opts.team && (login.role === "admin") !== roles.includes("admin")) throw new DomainError("This person has a login, so the administrator role is changed on the Team page.");
        if (!opts.team && (login.role === "owner") !== roles.includes("owner")) throw new DomainError("This person has a login, so the owner role is changed on the Team page.");
        const main = roles.includes(login.role) ? login.role : roles[0];
        await tx.update(users).set({ role: main, roles }).where(eq(users.id, login.id));
      }
    }
    if (areas.length) {
      const found = await tx.select({ id: territories.id }).from(territories).where(inArray(territories.id, areas));
      if (found.length !== areas.length) throw new DomainError("One of the areas no longer exists. Refresh and try again.");
    }
    const row = { name: v.name, phone: v.phone, role: roles[0], roles, active: v.active };
    const [saved] = id
      ? await tx.update(salespersons).set(row).where(eq(salespersons.id, id)).returning()
      : await tx.insert(salespersons).values(row).returning();
    if (!saved) throw new DomainError("Employee not found. It may have been deleted.");
    await tx.delete(salespersonTerritories).where(eq(salespersonTerritories.salespersonId, saved.id));
    if (areas.length) await tx.insert(salespersonTerritories).values(areas.map((territoryId) => ({ salespersonId: saved.id, territoryId })));
    return saved;
  });
}

const required = (label: string) => z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`);

export const customerInput = z.object({
  name: required("Shop name"),
  customerType: required("Customer type"),
  ownerName: required("Owner name"),
  phone: required("Phone").refine((v) => (v.match(/\d/g) ?? []).length >= 7, "Phone number looks too short"),
  address: required("Address"),
  licenseNo: optText,
  cnic: optText,
  awhPct: z.coerce.number().min(0, "AWH % can’t be negative").max(100, "AWH % can’t be more than 100").default(0),
  territoryId: optId,
  /** Empty = unlimited. */
  creditLimit: z
    .union([z.literal(""), z.null(), z.undefined(), z.coerce.number().min(0)])
    .transform((v) => (v === "" || v === null || v === undefined ? null : v)),
  creditDays: z.coerce.number().int().min(0).default(0),
  creditOverride: z.coerce.boolean().default(false),
  blocked: z.coerce.boolean().default(false),
});

export async function saveCustomer(input: unknown, id?: number) {
  const v = customerInput.parse(input);
  // Reuse the existing spelling of a type ("cash & carry" → "Cash & Carry") so lists group cleanly.
  let customerType = v.customerType?.trim().replace(/\s+/g, " ") || null;
  if (customerType) {
    const [same] = await db
      .selectDistinct({ t: customers.customerType })
      .from(customers)
      .where(sql`lower(${customers.customerType}) = lower(${customerType})`)
      .limit(1);
    if (same?.t) customerType = same.t;
  }
  const row = { ...v, customerType, awhPct: v.awhPct.toFixed(2), creditLimit: v.creditLimit === null ? null : m(v.creditLimit) };
  if (id) return (await db.update(customers).set(row).where(eq(customers.id, id)).returning())[0];
  return (await db.insert(customers).values(row).returning())[0];
}

export async function listMasters() {
  const [it, wh, sup, ter, sp, cu] = await Promise.all([
    db.select().from(items).orderBy(asc(items.name)),
    db.select().from(warehouses).orderBy(asc(warehouses.name)),
    db.select().from(suppliers).orderBy(asc(suppliers.name)),
    db.select().from(territories).orderBy(asc(territories.name)),
    db.select().from(salespersons).orderBy(asc(salespersons.name)),
    db.select().from(customers).orderBy(asc(customers.name)),
  ]);
  return { items: it, warehouses: wh, suppliers: sup, territories: ter, salespersons: sp, customers: cu };
}

const MASTER_TABLES = { customers, items, suppliers, warehouses, salespersons, territories } as const;

/** What to suggest instead of deleting a record that is already in use. */
const IN_USE_HINT: Record<keyof typeof MASTER_TABLES, string> = {
  customers: "Tick “Blocked” on the customer instead.",
  items: "Untick “Active” on the item instead.",
  suppliers: "Keep it; it no longer needs to be used.",
  warehouses: "Untick “Active” on the warehouse instead.",
  salespersons: "Untick “Active” on the employee instead.",
  territories: "Move its shops to another area first.",
};

/**
 * Delete a master record. Records used by any document, ledger row or other master are
 * protected by foreign keys, so history can never point at a missing customer/item.
 */
export async function deleteMaster(kind: keyof typeof MASTER_TABLES, id: number) {
  const t = MASTER_TABLES[kind];
  if (kind === "territories") {
    const children = await db.select({ id: territories.id }).from(territories).where(eq(territories.parentId, id)).limit(1);
    if (children.length) throw new DomainError("This main area has sub-areas. Delete or move them first.");
  }
  try {
    const res = await db.delete(t).where(eq(t.id, id)).returning({ id: t.id });
    if (!res.length) throw new DomainError("Record not found. It may already be deleted.");
  } catch (e) {
    const code = (e as { cause?: { code?: string } })?.cause?.code ?? (e as { code?: string })?.code;
    if (code === "23503") throw new DomainError(`It is already used in documents or other records, so it can’t be deleted. ${IN_USE_HINT[kind]}`);
    throw e;
  }
}
