import {
  pgTable,
  serial,
  bigserial,
  integer,
  bigint,
  text,
  boolean,
  numeric,
  date,
  timestamp,
  primaryKey,
  uniqueIndex,
  index,
  check,
  customType,
  jsonb,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { ChargeSnap, CustomValues, DocLayout, FieldConfig } from "@/lib/doc-fields";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

// numeric columns come back as strings; services convert with toNum().
const money = (name: string) => numeric(name, { precision: 14, scale: 2 });
const rate = (name: string) => numeric(name, { precision: 14, scale: 4 });
/** A percentage, 0–100. */
const pct = (name: string) => numeric(name, { precision: 5, scale: 2 }).notNull().default("0");
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ───────────────────────── tenancy & auth ─────────────────────────
// distributors/users/sessions/user_tokens/rate_limits are NOT row-level-secured: they are read
// before the tenant is known (login, invite links) or are the tenant itself.

/** A distributor = one tenant. Every table below with a `distributor_id` belongs to exactly one. */
export const distributors = pgTable("distributors", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** Printed on invoices. */
  address: text("address"),
  phone: text("phone"),
  licenseNo: text("license_no"),
  ntn: text("ntn"),
  /** Free text printed under the items: warranty (Form 2A), notes, terms. */
  invoiceFooter: text("invoice_footer"),
  /** Print the business header (name, address, phone, licence, NTN) at the top of invoices. */
  printName: boolean("print_name").notNull().default(true),
  /** Print `invoiceFooter` under the items. */
  printFooter: boolean("print_footer").notNull().default(true),
  active: boolean("active").notNull().default(true),
  /** Last day of the free trial: 30 days after sign-up (the column default), or after billing was introduced for older businesses. */
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }).notNull().default(sql`now() + interval '30 days'`),
  /** Subscription paid up to and including this day. null = never paid. */
  paidUntil: date("paid_until", { mode: "string" }),
  /** What the business is on: the free trial until a payment is recorded, then the plan it pays for. */
  plan: text("plan", { enum: ["trial", "starter", "growth", "scale"] }).notNull().default("trial"),
  createdAt: createdAt(),
});

/** Every payment the platform owner recorded for a business (read on /super). Not row-level-secured, like distributors. */
export const subscriptionPayments = pgTable(
  "subscription_payments",
  {
    id: serial("id").primaryKey(),
    distributorId: integer("distributor_id").notNull().references(() => distributors.id),
    plan: text("plan", { enum: ["starter", "growth", "scale"] }).notNull(),
    months: integer("months").notNull(),
    /** Rupees received, when the owner typed it. */
    amount: numeric("amount", { precision: 12, scale: 2 }),
    /** "Paid until" after this payment. */
    paidUntil: date("paid_until", { mode: "string" }).notNull(),
    /** Who recorded it (null once that login is gone). */
    recordedBy: integer("recorded_by"),
    createdAt: createdAt(),
  },
  (t) => [index("subscription_payments_distributor_idx").on(t.distributorId)],
);

export const USER_ROLES = ["admin", "salesperson", "delivery", "owner"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    distributorId: integer("distributor_id").notNull().references(() => distributors.id),
    name: text("name").notNull(),
    /** Stored lowercased. One email = one login across the whole platform. A login has an email, a phone, or both. */
    email: text("email"),
    /** Stored normalized (+923001234567, see src/lib/phone.ts). Riders often have no email and sign in with this. */
    phone: text("phone"),
    /** Main role (the first of `roles`). */
    role: text("role", { enum: USER_ROLES }).notNull(),
    /** Every role this login may use (salesperson + delivery can be combined). A DB trigger keeps `role` inside it. */
    roles: text("roles", { enum: USER_ROLES }).array().notNull().default(sql`'{}'`),
    /** invited = no password yet (waiting for the invite link to be used). */
    status: text("status", { enum: ["invited", "active", "disabled"] }).notNull().default("invited"),
    passwordHash: text("password_hash"),
    /** Optional link from a login to a row of the salespersons master. */
    salespersonId: integer("salesperson_id").references(() => salespersons.id, { onDelete: "set null" }),
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("users_email_uq").on(t.email),
    uniqueIndex("users_phone_uq").on(t.phone),
    index("users_distributor_idx").on(t.distributorId),
    /** A business has at most one owner login (disabled ones don't count). */
    uniqueIndex("users_one_owner_uq").on(t.distributorId).where(sql`role = 'owner' AND status <> 'disabled'`),
    check("users_login_ck", sql`${t.email} IS NOT NULL OR ${t.phone} IS NOT NULL`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** The role picked at sign-in or by switching. Falls back to the user's main role when no longer allowed. */
    role: text("role", { enum: USER_ROLES }),
    /** sha256 of the cookie token; the token itself is never stored. */
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    userAgent: text("user_agent"),
    /** Mobile app: Expo push token of the phone signed in with this session. */
    pushToken: text("push_token"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("sessions_token_uq").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

/** One-time links: `invite` (set first password) and `reset` (set a new one). Only the hash is stored. */
export const userTokens = pgTable(
  "user_tokens",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["invite", "reset"] }).notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("user_tokens_hash_uq").on(t.tokenHash), index("user_tokens_user_idx").on(t.userId)],
);

/** Fixed-window counters for login / sign-up throttling. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
});

/**
 * Tenant column. The DB fills it from the connection's `app.distributor_id` (set from the session
 * when a connection is checked out, see src/db/index.ts); row-level security hides all other tenants.
 */
const tenantId = () =>
  integer("distributor_id")
    .notNull()
    .references(() => distributors.id)
    .default(sql`nullif(current_setting('app.distributor_id', true), '')::int`);

/** Shared columns for every submittable document. */
const docCols = () => ({
  id: serial("id").primaryKey(),
  distributorId: tenantId(),
  no: text("no").notNull(),
  status: text("status", { enum: ["draft", "submitted", "cancelled"] }).notNull().default("draft"),
  date: date("date", { mode: "string" }).notNull(),
  remarks: text("remarks"),
  createdAt: createdAt(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
});

// ───────────────────────── masters ─────────────────────────

export const docCounters = pgTable(
  "doc_counters",
  {
    distributorId: tenantId(),
    series: text("series").notNull(),
    year: integer("year").notNull(),
    last: integer("last").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.distributorId, t.series, t.year] })],
);

export const items = pgTable("items", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  /** Generic (salt) name, e.g. "Ceftriaxone" for "Ivax 2gm". */
  genericName: text("generic_name"),
  /** Who we usually buy it from; null = "Other". Groups the Items list. */
  supplierId: integer("supplier_id").references((): AnyPgColumn => suppliers.id, { onDelete: "set null" }),
  pcsPerCarton: integer("pcs_per_carton").notNull().default(1),
  hasBatch: boolean("has_batch").notNull().default(false),
  /** Sale tax % charged on this item (0 for most medicines). */
  salesTaxPct: pct("sales_tax_pct"),
  /** Default rates are per PIECE. */
  buyRate: rate("buy_rate").notNull().default("0"),
  sellRate: rate("sell_rate").notNull().default("0"),
  reorderLevel: integer("reorder_level").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("items_dist_code_uq").on(t.distributorId, t.code)]);

export const batches = pgTable(
  "batches",
  {
    distributorId: tenantId(),
    id: serial("id").primaryKey(),
    itemId: integer("item_id").notNull().references(() => items.id),
    batchNo: text("batch_no").notNull(),
    expiryDate: date("expiry_date", { mode: "string" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("batches_item_batch_uq").on(t.itemId, t.batchNo)],
);

export const warehouses = pgTable("warehouses", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** Always "godown" now (vans were removed; old vans became warehouses). Kept for old rows / reports. */
  kind: text("kind", { enum: ["godown"] }).notNull().default("godown"),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("warehouses_dist_name_uq").on(t.distributorId, t.name)]);

export const suppliers = pgTable("suppliers", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone"),
  address: text("address"),
  /** Days from ordering to goods arriving. Smart reorder orders early enough to cover this gap. */
  leadDays: integer("lead_days").notNull().default(3),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("suppliers_dist_name_uq").on(t.distributorId, t.name)]);

/** Areas, two levels: a City (parent_id null) and its Sub-areas (parent_id = the city). */
export const territories = pgTable("territories", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  parentId: integer("parent_id"),
}, (t) => [uniqueIndex("territories_dist_name_uq").on(t.distributorId, t.name)]);

/**
 * Employees (shown as "Employees"; the table keeps its old name because every sales document points at it).
 * `role` matches the login roles: a Team login is always created for one employee of the same role.
 */
export const salespersons = pgTable("salespersons", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone"),
  role: text("role", { enum: USER_ROLES }).notNull().default("salesperson"),
  /** Every role of this employee; `role` is the first. A DB trigger keeps `role` inside it. */
  roles: text("roles", { enum: USER_ROLES }).array().notNull().default(sql`'{}'`),
  active: boolean("active").notNull().default(true),
}, (t) => [uniqueIndex("salespersons_dist_name_uq").on(t.distributorId, t.name)]);

/** Areas a salesperson covers. A city covers all its sub-areas. A shop belongs to whoever covers its area. */
export const salespersonTerritories = pgTable(
  "salesperson_territories",
  {
    distributorId: tenantId(),
    salespersonId: integer("salesperson_id").notNull().references(() => salespersons.id, { onDelete: "cascade" }),
    territoryId: integer("territory_id").notNull().references(() => territories.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.salespersonId, t.territoryId] }), index("salesperson_territories_territory_idx").on(t.territoryId)],
);

export const customers = pgTable("customers", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** Free text, e.g. "Retail shop", "Cash & Carry", "Wholesaler". Suggestions come from existing values. */
  customerType: text("customer_type"),
  ownerName: text("owner_name"),
  phone: text("phone"),
  address: text("address"),
  /** Drug sale licence no. and owner CNIC, printed on invoices. */
  licenseNo: text("license_no"),
  cnic: text("cnic"),
  /** Advance withholding tax (236H) % collected on each sale: e.g. 0.5 for an active-taxpayer shop. */
  awhPct: pct("awh_pct"),
  territoryId: integer("territory_id").references(() => territories.id),
  /** Legacy direct link (no longer edited). Only used for shops without an area; otherwise the area decides. */
  salespersonId: integer("salesperson_id").references(() => salespersons.id),
  /** null = unlimited, 0 = cash only. */
  creditLimit: money("credit_limit"),
  /** Invoice due date = invoice date + creditDays. */
  creditDays: integer("credit_days").notNull().default(0),
  /** Lets this customer's documents pass the credit check (v1 stand-in for a Credit Controller role). */
  creditOverride: boolean("credit_override").notNull().default(false),
  blocked: boolean("blocked").notNull().default(false),
  /** Shop location: saved from the first GPS order taken there. */
  lat: numeric("lat", { precision: 9, scale: 6 }),
  lng: numeric("lng", { precision: 9, scale: 6 }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("customers_dist_name_uq").on(t.distributorId, t.name)]);

// ───────────────────────── procurement ─────────────────────────

export const purchaseOrders = pgTable("purchase_orders", {
  ...docCols(),
  /** Custom field values (doc_fields), by field id. */
  custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
  /** What each custom money field came to when saved (document-level). */
  charges: jsonb("charges").$type<ChargeSnap[]>().notNull().default([]),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  closed: boolean("closed").notNull().default(false),
  total: money("total").notNull().default("0"),
}, (t) => [uniqueIndex("purchase_orders_dist_no_uq").on(t.distributorId, t.no)]);

export const poLines = pgTable("po_lines", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  poId: integer("po_id").notNull().references(() => purchaseOrders.id, { onDelete: "cascade" }),
  itemId: integer("item_id").notNull().references(() => items.id),
  qty: integer("qty").notNull(),
  rate: rate("rate").notNull(),
  /** Supplier's discount on the rate; amount = qty × rate × (1 − disc %). */
  discPct: pct("disc_pct"),
  amount: money("amount").notNull(),
  custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
  charges: jsonb("charges").$type<ChargeSnap[]>().notNull().default([]),
  /** SUM of submitted GRN line qty (accepted). */
  receivedQty: integer("received_qty").notNull().default(0),
  /** Free pieces promised by the supplier's scheme (not charged). */
  freeQty: integer("free_qty").notNull().default(0),
});

export const grns = pgTable("grns", {
  ...docCols(),
  /** Custom field values (doc_fields), by field id. */
  custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
  /** What each custom money field came to when saved (document-level). */
  charges: jsonb("charges").$type<ChargeSnap[]>().notNull().default([]),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  poId: integer("po_id").references(() => purchaseOrders.id),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  supplierRef: text("supplier_ref"),
  total: money("total").notNull().default("0"),
}, (t) => [uniqueIndex("grns_dist_no_uq").on(t.distributorId, t.no)]);

export const grnLines = pgTable("grn_lines", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  grnId: integer("grn_id").notNull().references(() => grns.id, { onDelete: "cascade" }),
  poLineId: integer("po_line_id").references(() => poLines.id),
  itemId: integer("item_id").notNull().references(() => items.id),
  qty: integer("qty").notNull(),
  rejectedQty: integer("rejected_qty").notNull().default(0),
  /** Free pieces received under a supplier scheme: enter stock at zero cost, never billed. */
  freeQty: integer("free_qty").notNull().default(0),
  rate: rate("rate").notNull(),
  /** Supplier's discount; stock goes in at the net rate. */
  discPct: pct("disc_pct"),
  amount: money("amount").notNull(),
  custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
  charges: jsonb("charges").$type<ChargeSnap[]>().notNull().default([]),
  batchNo: text("batch_no"),
  expiryDate: date("expiry_date", { mode: "string" }),
  batchId: integer("batch_id").references(() => batches.id),
  /** SUM of submitted purchase-bill line qty. */
  billedQty: integer("billed_qty").notNull().default(0),
});

export const purchaseBills = pgTable("purchase_bills", {
  ...docCols(),
  /** Custom field values (doc_fields), by field id. */
  custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
  /** What each custom money field came to when saved (document-level). */
  charges: jsonb("charges").$type<ChargeSnap[]>().notNull().default([]),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  grnId: integer("grn_id").references(() => grns.id),
  supplierBillNo: text("supplier_bill_no"),
  dueDate: date("due_date", { mode: "string" }),
  total: money("total").notNull().default("0"),
}, (t) => [uniqueIndex("purchase_bills_dist_no_uq").on(t.distributorId, t.no)]);

export const billLines = pgTable("bill_lines", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  billId: integer("bill_id").notNull().references(() => purchaseBills.id, { onDelete: "cascade" }),
  grnLineId: integer("grn_line_id").notNull().references(() => grnLines.id),
  itemId: integer("item_id").notNull().references(() => items.id),
  qty: integer("qty").notNull(),
  rate: rate("rate").notNull(),
  discPct: pct("disc_pct"),
  amount: money("amount").notNull(),
  custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
  charges: jsonb("charges").$type<ChargeSnap[]>().notNull().default([]),
});

export const supplierPayments = pgTable("supplier_payments", {
  ...docCols(),
  supplierId: integer("supplier_id").notNull().references(() => suppliers.id),
  amount: money("amount").notNull(),
  method: text("method", { enum: ["cash", "bank", "cheque"] }).notNull().default("cash"),
  reference: text("reference"),
}, (t) => [uniqueIndex("supplier_payments_dist_no_uq").on(t.distributorId, t.no)]);

export const supplierPaymentAllocations = pgTable("supplier_payment_allocations", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  paymentId: integer("payment_id").notNull().references(() => supplierPayments.id, { onDelete: "cascade" }),
  billId: integer("bill_id").notNull().references(() => purchaseBills.id),
  amount: money("amount").notNull(),
});

// ───────────────────────── selling ─────────────────────────

export const salesOrders = pgTable("sales_orders", {
  ...docCols(),
  /** Custom field values (doc_fields), by field id. */
  custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
  /** What each custom money field came to when saved (document-level). */
  charges: jsonb("charges").$type<ChargeSnap[]>().notNull().default([]),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  salespersonId: integer("salesperson_id").references(() => salespersons.id),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  closed: boolean("closed").notNull().default(false),
  total: money("total").notNull().default("0"),
  /** Where a salesperson booked it: gps (phone location) or manual (typed). null = booked in the office. */
  locType: text("loc_type", { enum: ["gps", "manual"] }),
  lat: numeric("lat", { precision: 9, scale: 6 }),
  lng: numeric("lng", { precision: 9, scale: 6 }),
  locAccuracyM: integer("loc_accuracy_m"),
  /** When the phone took the reading. */
  locCapturedAt: timestamp("loc_captured_at", { withTimezone: true }),
  /** The typed location (manual). */
  locText: text("loc_text"),
  /** Why the location looks wrong (far from the shop, made-up looking point…). The order still goes through. */
  locFlag: text("loc_flag"),
}, (t) => [uniqueIndex("sales_orders_dist_no_uq").on(t.distributorId, t.no)]);

export const soLines = pgTable("so_lines", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  soId: integer("so_id").notNull().references(() => salesOrders.id, { onDelete: "cascade" }),
  itemId: integer("item_id").notNull().references(() => items.id),
  /** Batch the customer asked for. null = soonest expiry first (FEFO). */
  batchId: integer("batch_id").references(() => batches.id),
  qty: integer("qty").notNull(),
  rate: rate("rate").notNull(),
  amount: money("amount").notNull(),
  custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
  charges: jsonb("charges").$type<ChargeSnap[]>().notNull().default([]),
  /** Trade price per piece before discount. `rate` = amount ÷ qty (net of discount, plus taxes). */
  tp: rate("tp").notNull().default("0"),
  discPct: pct("disc_pct"),
  /** Sale tax % (from the item). */
  taxPct: pct("tax_pct"),
  /** Advance withholding (236H) % (from the customer). */
  awhPct: pct("awh_pct"),
  /** Free pieces (scheme). Not charged; they leave stock with the qty. */
  bonusQty: integer("bonus_qty").notNull().default(0),
  /** SUM of submitted invoice line qty. */
  invoicedQty: integer("invoiced_qty").notNull().default(0),
});

export const salesInvoices = pgTable("sales_invoices", {
  ...docCols(),
  /** Custom field values (doc_fields), by field id. */
  custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
  /** What each custom money field came to when saved (document-level). */
  charges: jsonb("charges").$type<ChargeSnap[]>().notNull().default([]),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  soId: integer("so_id").references(() => salesOrders.id),
  salespersonId: integer("salesperson_id").references(() => salespersons.id),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  dueDate: date("due_date", { mode: "string" }),
  total: money("total").notNull().default("0"),
  /** Cost of goods delivered (from stock ledger). */
  cost: money("cost").notNull().default("0"),
  /** Collected on delivery. On submit a Receipt is created for it; only the rest is sold on credit. */
  paidNow: money("paid_now").notNull().default("0"),
  paidMethod: text("paid_method", { enum: ["cash", "bank", "cheque"] }),
  paidReference: text("paid_reference"),
  /** The Receipt auto-created for `paidNow`; cancelled together with the invoice. */
  paidReceiptId: integer("paid_receipt_id"),
  /** When the goods reached the shop. null = invoiced but not delivered yet (shows up in Deliveries). */
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
}, (t) => [uniqueIndex("sales_invoices_dist_no_uq").on(t.distributorId, t.no)]);

export const invoiceLines = pgTable("invoice_lines", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  invoiceId: integer("invoice_id").notNull().references(() => salesInvoices.id, { onDelete: "cascade" }),
  soLineId: integer("so_line_id").references(() => soLines.id),
  itemId: integer("item_id").notNull().references(() => items.id),
  /** Deliver from this batch only. null = soonest expiry first (FEFO). */
  batchId: integer("batch_id").references(() => batches.id),
  qty: integer("qty").notNull(),
  rate: rate("rate").notNull(),
  amount: money("amount").notNull(),
  custom: jsonb("custom").$type<CustomValues>().notNull().default({}),
  charges: jsonb("charges").$type<ChargeSnap[]>().notNull().default([]),
  /** Trade price per piece before discount. `rate` = amount ÷ qty (net of discount, plus taxes). */
  tp: rate("tp").notNull().default("0"),
  discPct: pct("disc_pct"),
  /** Sale tax % (from the item). */
  taxPct: pct("tax_pct"),
  /** Advance withholding (236H) % (from the customer). */
  awhPct: pct("awh_pct"),
  /** Free pieces (scheme). Not charged; they leave stock with the qty. */
  bonusQty: integer("bonus_qty").notNull().default(0),
  /** SUM of submitted return line qty. */
  returnedQty: integer("returned_qty").notNull().default(0),
});

/** Which batches (FEFO) an invoice line was delivered from, and at what cost. */
export const invoiceLineAllocations = pgTable("invoice_line_allocations", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  invoiceLineId: integer("invoice_line_id").notNull().references(() => invoiceLines.id, { onDelete: "cascade" }),
  batchId: integer("batch_id").references(() => batches.id),
  qty: integer("qty").notNull(),
  costRate: rate("cost_rate").notNull(),
});

export const salesReturns = pgTable("sales_returns", {
  ...docCols(),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  invoiceId: integer("invoice_id").notNull().references(() => salesInvoices.id),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  reason: text("reason", { enum: ["unsold", "damaged", "expired", "wrong_item", "other"] }).notNull().default("unsold"),
  total: money("total").notNull().default("0"),
}, (t) => [uniqueIndex("sales_returns_dist_no_uq").on(t.distributorId, t.no)]);

export const returnLines = pgTable("return_lines", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  returnId: integer("return_id").notNull().references(() => salesReturns.id, { onDelete: "cascade" }),
  invoiceLineId: integer("invoice_line_id").notNull().references(() => invoiceLines.id),
  itemId: integer("item_id").notNull().references(() => items.id),
  qty: integer("qty").notNull(),
  rate: rate("rate").notNull(),
  amount: money("amount").notNull(),
  /** good = back to sellable stock; damaged = credit the customer, no stock. */
  condition: text("condition", { enum: ["good", "damaged"] }).notNull().default("good"),
});

export const receipts = pgTable("receipts", {
  ...docCols(),
  customerId: integer("customer_id").notNull().references(() => customers.id),
  salespersonId: integer("salesperson_id").references(() => salespersons.id),
  amount: money("amount").notNull(),
  method: text("method", { enum: ["cash", "bank", "cheque"] }).notNull().default("cash"),
  reference: text("reference"),
}, (t) => [uniqueIndex("receipts_dist_no_uq").on(t.distributorId, t.no)]);

export const receiptAllocations = pgTable("receipt_allocations", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  receiptId: integer("receipt_id").notNull().references(() => receipts.id, { onDelete: "cascade" }),
  invoiceId: integer("invoice_id").notNull().references(() => salesInvoices.id),
  amount: money("amount").notNull(),
});

// ───────────────────────── inventory documents ─────────────────────────

export const stockTransfers = pgTable("stock_transfers", {
  ...docCols(),
  fromWarehouseId: integer("from_warehouse_id").notNull().references(() => warehouses.id),
  toWarehouseId: integer("to_warehouse_id").notNull().references(() => warehouses.id),
}, (t) => [uniqueIndex("stock_transfers_dist_no_uq").on(t.distributorId, t.no)]);

export const transferLines = pgTable("transfer_lines", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  transferId: integer("transfer_id").notNull().references(() => stockTransfers.id, { onDelete: "cascade" }),
  itemId: integer("item_id").notNull().references(() => items.id),
  batchId: integer("batch_id").references(() => batches.id),
  qty: integer("qty").notNull(),
});

export const stockAdjustments = pgTable("stock_adjustments", {
  ...docCols(),
  warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
  reason: text("reason", { enum: ["count", "damage", "expiry", "opening", "other"] }).notNull().default("count"),
}, (t) => [uniqueIndex("stock_adjustments_dist_no_uq").on(t.distributorId, t.no)]);

export const adjustmentLines = pgTable("adjustment_lines", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  adjustmentId: integer("adjustment_id").notNull().references(() => stockAdjustments.id, { onDelete: "cascade" }),
  itemId: integer("item_id").notNull().references(() => items.id),
  batchId: integer("batch_id").references(() => batches.id),
  batchNo: text("batch_no"),
  expiryDate: date("expiry_date", { mode: "string" }),
  /** Signed: +found/opening, −loss. */
  qtyChange: integer("qty_change").notNull(),
  /** Rate for positive changes (per piece); losses go out at valuation rate. */
  rate: rate("rate").notNull().default("0"),
});

// ───────────────────────── ledgers ─────────────────────────

export const stockLedger = pgTable(
  "stock_ledger",
  {
    distributorId: tenantId(),
    id: bigserial("id", { mode: "number" }).primaryKey(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
    itemId: integer("item_id").notNull().references(() => items.id),
    warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
    batchId: integer("batch_id").references(() => batches.id),
    /** Signed pieces: + in, − out. */
    qty: integer("qty").notNull(),
    /** Incoming rate for inward rows, valuation rate used for outward rows. */
    rate: rate("rate").notNull(),
    valueChange: money("value_change").notNull(),
    /** Item × warehouse running state after this row. */
    qtyAfter: integer("qty_after").notNull(),
    valuationRateAfter: rate("valuation_rate_after").notNull(),
    voucherType: text("voucher_type").notNull(),
    voucherId: integer("voucher_id").notNull(),
    voucherLineId: integer("voucher_line_id"),
    reversesId: bigint("reverses_id", { mode: "number" }),
  },
  (t) => [
    index("stock_ledger_item_wh_idx").on(t.itemId, t.warehouseId, t.id),
    index("stock_ledger_voucher_idx").on(t.voucherType, t.voucherId),
  ],
);

/** Cache of item × warehouse balance; updated in the same tx as stock_ledger. */
export const stockBalances = pgTable(
  "stock_balances",
  {
    distributorId: tenantId(),
    itemId: integer("item_id").notNull().references(() => items.id),
    warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
    qty: integer("qty").notNull().default(0),
    value: money("value").notNull().default("0"),
    valuationRate: rate("valuation_rate").notNull().default("0"),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.warehouseId] })],
);

/** Batch qty per warehouse. batch_id 0 is not used; non-batch items have no rows here. */
export const batchBalances = pgTable(
  "batch_balances",
  {
    distributorId: tenantId(),
    itemId: integer("item_id").notNull().references(() => items.id),
    warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
    batchId: integer("batch_id").notNull().references(() => batches.id),
    qty: integer("qty").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.warehouseId, t.batchId] })],
);

/**
 * AR/AP open-item ledger. amount > 0 = party owes more (customer owes us / we owe supplier).
 * An invoice's outstanding = SUM(amount) WHERE against = that invoice.
 */
export const partyLedger = pgTable(
  "party_ledger",
  {
    distributorId: tenantId(),
    id: bigserial("id", { mode: "number" }).primaryKey(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
    date: date("date", { mode: "string" }).notNull(),
    partyType: text("party_type", { enum: ["customer", "supplier"] }).notNull(),
    partyId: integer("party_id").notNull(),
    amount: money("amount").notNull(),
    voucherType: text("voucher_type").notNull(),
    voucherId: integer("voucher_id").notNull(),
    againstType: text("against_type").notNull(),
    againstId: integer("against_id").notNull(),
    dueDate: date("due_date", { mode: "string" }),
    reversesId: bigint("reverses_id", { mode: "number" }),
  },
  (t) => [
    index("party_ledger_party_idx").on(t.partyType, t.partyId),
    index("party_ledger_against_idx").on(t.againstType, t.againstId),
    index("party_ledger_voucher_idx").on(t.voucherType, t.voucherId),
  ],
);

// ───────────────────────── attachments ─────────────────────────

/** Proof files (payment slips, cheque photos, PDFs) attached to any document. Max 10 MB each. */
export const attachments = pgTable(
  "attachments",
  {
    distributorId: tenantId(),
    id: serial("id").primaryKey(),
    docKind: text("doc_kind").notNull(),
    docId: integer("doc_id").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    data: bytea("data").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("attachments_doc_idx").on(t.docKind, t.docId)],
);

// ───────────────────────── activity / notifications ─────────────────────────

/**
 * One row per action done in the system (saved, submitted, cancelled, deleted, setup changes, files).
 * Feeds the bell + /notifications. `actor` is the user's name (only "Admin" until roles land).
 */
export const activityLog = pgTable(
  "activity_log",
  {
    distributorId: tenantId(),
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    actor: text("actor").notNull(),
    /** The login that did it (null for system jobs and older rows). The live feed skips your own actions. */
    actorId: integer("actor_id"),
    action: text("action").notNull(),
    /** A DocKind ("sales_invoice") or a MasterKind ("customers"). */
    entityKind: text("entity_kind").notNull(),
    entityId: integer("entity_id"),
    /** Doc no or record name at the time (kept even after a delete). */
    ref: text("ref"),
    party: text("party"),
    amount: money("amount"),
    note: text("note"),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [index("activity_log_at_idx").on(t.at), index("activity_log_unread_idx").on(t.readAt)],
);

// ───────────────────────── deliveries ─────────────────────────

export const DELIVERY_STATUS = ["assigned", "out", "delivered", "partial", "failed", "cancelled"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUS)[number];

/**
 * One stop for a delivery man: a sales order handed to him to deliver. When he finishes it, the sales invoice
 * (and the receipt for money collected) is created from the order, so the admin does not have to.
 * assigned = given to him, out = he started his route, delivered = everything delivered,
 * partial = some goods came back (they stay open on the order), failed = nothing delivered, cancelled = taken back.
 */
export const deliveries = pgTable(
  "deliveries",
  {
    distributorId: tenantId(),
    id: serial("id").primaryKey(),
    /** order = a confirmed sales order he will invoice on delivery; invoice = an invoice already made that he now delivers. */
    kind: text("kind", { enum: ["order", "invoice"] }).notNull().default("order"),
    soId: integer("so_id").references(() => salesOrders.id),
    customerId: integer("customer_id").notNull().references(() => customers.id),
    /** order: stock leaves here when the invoice is made. invoice: goods he brings back go here. */
    warehouseId: integer("warehouse_id").notNull().references(() => warehouses.id),
    /** The delivery man's login (users.id). */
    assignedTo: integer("assigned_to").notNull().references(() => users.id),
    assignedBy: integer("assigned_by").references(() => users.id),
    status: text("status", { enum: DELIVERY_STATUS }).notNull().default("assigned"),
    invoiceId: integer("invoice_id").references(() => salesInvoices.id),
    /** Cash / bank money he took at the shop. */
    collected: money("collected").notNull().default("0"),
    payMethod: text("pay_method"),
    /** Cheque / transaction number he noted with the money. */
    payReference: text("pay_reference"),
    /** Why goods came back, or any remark from the delivery man. */
    note: text("note"),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    /** Set while a completion is being saved, so a double tap cannot create two invoices. */
    finishingAt: timestamp("finishing_at", { withTimezone: true }),
  },
  (t) => [
    index("deliveries_man_idx").on(t.assignedTo, t.status),
    // An order can only be out with one delivery man at a time.
    uniqueIndex("deliveries_active_so_uq").on(t.soId).where(sql`status IN ('assigned', 'out')`),
    uniqueIndex("deliveries_active_invoice_uq").on(t.invoiceId).where(sql`status IN ('assigned', 'out')`),
  ],
);

export const deliveryLines = pgTable("delivery_lines", {
  distributorId: tenantId(),
  id: serial("id").primaryKey(),
  deliveryId: integer("delivery_id").notNull().references(() => deliveries.id, { onDelete: "cascade" }),
  /** One of these is set: the order line he will invoice, or the invoice line he delivers. */
  soLineId: integer("so_line_id").references(() => soLines.id),
  invoiceLineId: integer("invoice_line_id").references(() => invoiceLines.id),
  itemId: integer("item_id").notNull().references(() => items.id),
  qtyPlanned: integer("qty_planned").notNull(),
  qtyDelivered: integer("qty_delivered").notNull().default(0),
  /** Why this line was not fully delivered. */
  reason: text("reason"),
});

// ───────────────────────── in-app notifications for one person ─────────────────────────

/** Messages for a single login (e.g. "New delivery assigned to you"). The admin feed is activity_log instead. */
export const userNotifications = pgTable(
  "user_notifications",
  {
    distributorId: tenantId(),
    id: serial("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    title: text("title").notNull(),
    body: text("body"),
    href: text("href"),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [index("user_notifications_user_idx").on(t.userId, t.at)],
);

// ───────────────────────── configurable document columns ─────────────────────────

/** A column a business added to its documents (see lib/doc-fields). */
export const docFields = pgTable(
  "doc_fields",
  {
    distributorId: tenantId(),
    id: serial("id").primaryKey(),
    /** Name used in formulas. */
    key: text("key").notNull(),
    label: text("label").notNull(),
    docKinds: text("doc_kinds").array().notNull().default(sql`'{}'`),
    scope: text("scope", { enum: ["header", "line"] }).notNull().default("line"),
    type: text("type").notNull(),
    role: text("role").notNull().default("info"),
    config: jsonb("config").$type<FieldConfig>().notNull().default({}),
    required: boolean("required").notNull().default(false),
    /** Archived fields stay on old documents but are not offered any more. */
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("doc_fields_key_uq").on(t.distributorId, t.key)],
);

/** Column order / names / visibility of one document type, on screen and on paper. */
export const docLayouts = pgTable(
  "doc_layouts",
  {
    distributorId: tenantId(),
    docKind: text("doc_kind").notNull(),
    layout: jsonb("layout").$type<DocLayout>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.distributorId, t.docKind] })],
);
