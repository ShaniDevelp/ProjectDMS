import { sql } from "drizzle-orm";
import { authDb } from "@/db";

/**
 * Fixed-window counter in Postgres (works across server instances).
 * Returns false once `max` hits were made within `windowSec`.
 */
export async function allow(key: string, max: number, windowSec: number): Promise<boolean> {
  const res = await authDb.execute<{ count: number }>(sql`
    INSERT INTO rate_limits (key, count, reset_at) VALUES (${key}, 1, now() + make_interval(secs => ${windowSec}))
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
      reset_at = CASE WHEN rate_limits.reset_at <= now() THEN now() + make_interval(secs => ${windowSec}) ELSE rate_limits.reset_at END
    RETURNING count`);
  return res.rows[0].count <= max;
}
