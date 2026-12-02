import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

const test = process.argv[2] === "--test";
const appUrl = (test ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL) ?? "";
const adminUrl = (test ? process.env.TEST_ADMIN_DATABASE_URL : process.env.ADMIN_DATABASE_URL) || appUrl;

const pool = new Pool({ connectionString: adminUrl });
await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });

// Tenant isolation is row-level security, which Postgres never applies to superusers/owners
// with BYPASSRLS. The app therefore connects as a plain role that only gets table privileges.
const app = new URL(appUrl);
const admin = new URL(adminUrl);
if (app.username !== admin.username) {
  const role = decodeURIComponent(app.username);
  if (!/^[a-z_][a-z0-9_]*$/i.test(role)) throw new Error(`Unsafe role name: ${role}`);
  const pw = decodeURIComponent(app.password).replaceAll("'", "''");
  const db = admin.pathname.slice(1);
  await pool.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN
      CREATE ROLE ${role} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${pw}';
    ELSE
      -- Managed hosts (Neon) don't let the owner change the SUPERUSER / BYPASSRLS flags: fall back to the
      -- password only, then to leaving the role as it is. Such a role is created non-superuser anyway.
      BEGIN
        ALTER ROLE ${role} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${pw}';
      EXCEPTION WHEN insufficient_privilege THEN
        BEGIN
          ALTER ROLE ${role} LOGIN PASSWORD '${pw}';
        EXCEPTION WHEN insufficient_privilege THEN
          RAISE NOTICE 'Could not alter role ${role}; leaving it as it is';
        END;
      END;
    END IF; END $$`);
  await pool.query(`GRANT CONNECT ON DATABASE "${db}" TO ${role}`);
  await pool.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
  await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public TO ${role}`);
  await pool.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${role}`);
  await pool.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON TABLES TO ${role}`);
  await pool.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${role}`);
}
await pool.end();
console.log("migrated", adminUrl.replace(/:[^:@/]+@/, ":***@"), app.username !== admin.username ? `(app role: ${app.username})` : "");
