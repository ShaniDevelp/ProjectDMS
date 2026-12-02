import { Pool } from "pg";
import { authDb, pool, setTenantOverride } from "@/db";
import { distributors, users } from "@/db/schema";
import { hashPassword } from "@/server/auth/password";
import { createSession } from "@/server/auth/session";
import { saveCustomer, saveItem, saveSalesperson, saveSupplier, saveTerritory, saveWarehouse } from "@/server/masters";

// RESTART IDENTITY needs table/sequence ownership, which the restricted app role (rightly) lacks.
const adminPool = new Pool({ connectionString: process.env.TEST_ADMIN_DATABASE_URL || process.env.TEST_DATABASE_URL, max: 1 });

export async function resetDb() {
  const res = await adminPool.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE '__drizzle%'",
  );
  const names = res.rows.map((r) => `"${r.tablename}"`).join(", ");
  await adminPool.query(`TRUNCATE ${names} RESTART IDENTITY CASCADE`);
  // Every test starts as a fresh distributor; the app code reads the tenant like it would from a session.
  const tenant = await newTenant("Test Distributor");
  setTenantOverride(tenant.id);
}

/** Create another distributor (does not switch to it). */
export async function newTenant(name: string) {
  const [d] = await authDb.insert(distributors).values({ name }).returning();
  return d;
}

/** An active user in a distributor, ready to sign in with `password`. */
export async function makeUser(distributorId: number, over: Partial<typeof users.$inferInsert> = {}) {
  const [u] = await authDb
    .insert(users)
    .values({
      distributorId,
      name: "Test User",
      email: `user${Math.random().toString(36).slice(2, 8)}@example.com`,
      role: "admin",
      status: "active",
      passwordHash: await hashPassword(over.passwordHash ? "unused" : "correct horse battery"),
      ...over,
    })
    .returning();
  return u;
}

/** A session cookie token for the user (what the browser would send). */
export async function tokenFor(userId: number) {
  return (await createSession(userId)).token;
}

export async function closeDb() {
  await adminPool.end();
  await pool.end();
}

export async function seedBasics() {
  const godown = await saveWarehouse({ name: "Main Godown" });
  // A second warehouse to move stock into (vans were removed; the key stays for the older tests).
  const van = await saveWarehouse({ name: "Branch Godown" });
  const supplier = await saveSupplier({ name: "ABC Foods" });
  const city = await saveTerritory({ name: "Lahore", level: "city" });
  const ali = await saveSalesperson({ name: "Ali", role: "salesperson", territoryIds: [city.id] });
  const tea = await saveItem({ code: "TEA950", name: "Tea 950g", pcsPerCarton: 12, buyRate: 900, sellRate: 1000 });
  const oil = await saveItem({ code: "OIL5L", name: "Cooking Oil 5L", pcsPerCarton: 4, hasBatch: true, buyRate: 2500, sellRate: 2800 });
  const shop = await saveCustomer({ name: "Bilal Store", customerType: "Retail shop", ownerName: "Owner", phone: "0300-1234567", address: "Main Road", territoryId: city.id, creditLimit: 100000, creditDays: 15 });
  return { godown, van, supplier, city, ali, tea, oil, shop };
}
