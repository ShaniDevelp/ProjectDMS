/**
 * Create a login for an existing distributor, e.g. the "Default Distributor" that owns data from before
 * multi-tenancy, or to recover access. New businesses should use the /signup page instead.
 *
 * Usage: npx tsx scripts/create-admin.mts <email> <password> [distributorId=1] [name]
 */
import "dotenv/config";

const [email, password, distributorArg = "1", ...nameParts] = process.argv.slice(2);
if (!email || !password) {
  console.error("Usage: npx tsx scripts/create-admin.mts <email> <password> [distributorId=1] [name]");
  process.exit(1);
}

const { authDb, authPool, pool } = await import("../src/db/index.ts");
const { distributors, users } = await import("../src/db/schema.ts");
const { hashPassword } = await import("../src/server/auth/password.ts");
const { emailSchema, passwordSchema } = await import("../src/server/auth/service.ts");
const { eq } = await import("drizzle-orm");

const distributorId = Number(distributorArg);
const [d] = await authDb.select().from(distributors).where(eq(distributors.id, distributorId));
if (!d) throw new Error(`No distributor with id ${distributorId}`);

await authDb.insert(users).values({
  distributorId,
  name: nameParts.join(" ") || "Administrator",
  email: emailSchema.parse(email),
  role: "admin",
  status: "active",
  passwordHash: await hashPassword(passwordSchema.parse(password)),
});
console.log(`Admin ${email} created for "${d.name}" (id ${distributorId}).`);
await pool.end();
await authPool.end();
