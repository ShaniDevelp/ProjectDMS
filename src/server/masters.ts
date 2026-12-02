import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { customers, items, salespersonTerritories, salespersons, suppliers, territories, USER_ROLES, users, warehouses } from "@/db/schema";
import { DomainError, m, r } from "./util";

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
  code: z.string().trim().min(1, "Code is required"),
  name: z.string().trim().min(1, "Name is required"),
  pcsPerCarton: z.coerce.number().int().min(1).default(1),
  hasBatch: z.coerce.boolean().default(false),
  buyRate: z.coerce.number().min(0).default(0),
  sellRate: z.coerce.number().min(0).default(0),
  reorderLevel: z.coerce.number().int().min(0).default(0),
  active: z.coerce.boolean().default(true),
});

export async function saveItem(input: unknown, id?: number) {
  const v = itemInput.parse(input);
  const row = { ...v, buyRate: r(v.buyRate), sellRate: r(v.sellRate) };
  if (id) return (await db.update(items).set(row).where(eq(items.id, id)).returning())[0];
  return (await db.insert(items).values(row).returning())[0];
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
  .refine((v) => v.level === "city" || v.parentId, { message: "Pick the city this sub-area is in", path: ["parentId"] });

export async function saveTerritory(input: unknown, id?: number) {
  const v = territoryInput.parse(input);
  const parentId = v.level === "city" ? null : v.parentId;
  if (parentId) {
    if (parentId === id) throw new DomainError("An area can't be inside itself.");
    const [city] = await db.select({ id: territories.id }).from(territories).where(and(eq(territories.id, parentId), isNull(territories.parentId)));
    if (!city) throw new DomainError("Sub-areas can only be added inside a city.");
    if (id) {
      const [child] = await db.select({ id: territories.id }).from(territories).where(eq(territories.parentId, id)).limit(1);
      if (child) throw new DomainError("This city has sub-areas, so it can't become a sub-area. Move or delete its sub-areas first.");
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
  territoryIds: idList,
  active: z.coerce.boolean().default(true),
});

export async function saveSalesperson(input: unknown, id?: number) {
  const v = salespersonInput.parse(input);
  const areas = v.role === "salesperson" ? v.territoryIds : [];
  return db.transaction(async (tx) => {
    if (id) {
      // The login's role always matches its employee: change it on the Team page, where logins are managed.
      const [login] = await tx.select({ role: users.role }).from(users).where(eq(users.salespersonId, id)).limit(1);
      if (login && login.role !== v.role) throw new DomainError("This employee has a login, so their role is changed on the Team page.");
    }
    if (areas.length) {
      const found = await tx.select({ id: territories.id }).from(territories).where(inArray(territories.id, areas));
      if (found.length !== areas.length) throw new DomainError("One of the areas no longer exists. Refresh and try again.");
    }
    const row = { name: v.name, phone: v.phone, role: v.role, active: v.active };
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
  const row = { ...v, customerType, creditLimit: v.creditLimit === null ? null : m(v.creditLimit) };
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
    if (children.length) throw new DomainError("This city has sub-areas. Delete or move them first.");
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
