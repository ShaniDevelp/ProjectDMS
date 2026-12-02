import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import * as schema from "./schema";

/**
 * Multi-tenancy
 * -------------
 * Every business table has a `distributor_id` and a Postgres row-level-security policy that only
 * shows rows where it equals the connection setting `app.distributor_id`. The setting is written
 * each time a connection is checked out of the pool (see `tenantPool` below), using the tenant of
 * whoever is making the current request. The column default reads the same setting, so inserts need
 * no tenant argument anywhere in the code. No tenant → no rows visible, inserts fail (fail closed).
 *
 * Who the "current tenant" is, in order:
 *  1. `runAsTenant(id, fn)`  (scripts, background work)
 *  2. `setTenantOverride(id)` (tests)
 *  3. the signed-in user of the current web request (cookie → session → distributor)
 */

const tenantStore = new AsyncLocalStorage<number | null>();
let tenantOverride: number | null = null;

/** `fn` may return a drizzle query builder: it is awaited inside the scope so the query runs as that tenant. */
export function runAsTenant<T>(distributorId: number | null, fn: () => PromiseLike<T>): Promise<T> {
  return tenantStore.run(distributorId, async () => await fn());
}

/** Process-wide tenant for scripts and tests. Pass null to clear. */
export function setTenantOverride(distributorId: number | null) {
  tenantOverride = distributorId;
}

async function currentTenant(): Promise<number | null> {
  const scoped = tenantStore.getStore();
  if (scoped !== undefined) return scoped;
  if (tenantOverride !== null) return tenantOverride;
  try {
    // Loaded lazily: it needs `next/headers`, which only exists inside a web request.
    const { requestTenantId } = await import("@/server/auth/request-tenant");
    return await requestTenantId();
  } catch {
    return null;
  }
}

const globalForDb = globalThis as unknown as { __dmsPool?: Pool; __dmsAuthPool?: Pool };

function createTenantPool(): Pool {
  const base = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  const rawConnect = base.connect.bind(base) as () => Promise<PoolClient>;
  let checked: Promise<void> | null = null;

  /** Superusers and BYPASSRLS roles skip row-level security: refuse to run as one. */
  const assertRestrictedRole = (client: PoolClient) =>
    (checked ??= client
      .query<{ bad: boolean }>("SELECT (rolsuper OR rolbypassrls) AS bad FROM pg_roles WHERE rolname = current_user")
      .then((r) => {
        if (r.rows[0]?.bad && process.env.ALLOW_RLS_BYPASS !== "1") {
          throw new Error(
            "DATABASE_URL connects as a role that bypasses row-level security (superuser/BYPASSRLS). " +
              "Use the restricted app role (see .env.example) so tenants stay isolated.",
          );
        }
      }));

  /**
   * Tenant each pooled connection was last set to. The setting is session-level and only ever written here, outside any
   * transaction, so while it matches we can skip re-sending it: one network round trip saved per query, which matters a
   * lot when the database is far away. A client released with an error is destroyed by the pool, taking its entry along.
   */
  const tenantOf = new WeakMap<PoolClient, string>();

  const connect = async (): Promise<PoolClient> => {
    const tenant = await currentTenant();
    const want = tenant === null ? "" : String(tenant);
    const client = await rawConnect();
    try {
      await assertRestrictedRole(client);
      if (tenantOf.get(client) !== want) {
        tenantOf.delete(client);
        await client.query("SELECT set_config('app.distributor_id', $1, false)", [want]);
        tenantOf.set(client, want);
      }
    } catch (e) {
      client.release(e as Error);
      throw e;
    }
    return client;
  };
  const query = async (...args: unknown[]) => {
    const client = await connect();
    try {
      return await (client.query as (...a: unknown[]) => Promise<unknown>)(...args);
    } finally {
      client.release();
    }
  };
  // drizzle only needs `connect` (transactions) and `query` (everything else).
  (base as unknown as { connect: typeof connect }).connect = connect;
  (base as unknown as { query: typeof query }).query = query;
  return base;
}

const pool = globalForDb.__dmsPool ?? createTenantPool();
/** Plain pool for the tables that are not tenant-scoped (users, sessions, tokens, distributors). */
const authPool = globalForDb.__dmsAuthPool ?? new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
if (process.env.NODE_ENV !== "production") {
  globalForDb.__dmsPool = pool;
  globalForDb.__dmsAuthPool = authPool;
}

export const db = drizzle(pool, { schema });
/** Use ONLY for users/sessions/user_tokens/distributors/rate_limits. Tenant tables return nothing here. */
export const authDb = drizzle(authPool, { schema });
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;
export { pool, authPool, schema };
