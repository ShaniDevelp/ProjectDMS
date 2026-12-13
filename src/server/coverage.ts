import { sql, type SQL } from "drizzle-orm";

/*
 * Which salesperson a shop belongs to. Salespeople are assigned areas (salesperson_territories); a city covers all
 * its sub-areas. A shop belongs to every salesperson covering its area. Shops with no area fall back to the old
 * direct customers.salesperson_id link, so they are not lost.
 */

/** SQL condition: salesperson `sp` (id or SQL expression) covers the shop whose customers row is aliased `c`. */
export function coversShop(sp: number | SQL, c: string = "c"): SQL {
  const cu = sql.raw(c);
  return sql`(EXISTS (SELECT 1 FROM salesperson_territories st JOIN territories tt ON tt.id = ${cu}.territory_id
      WHERE st.salesperson_id = ${sp} AND st.territory_id IN (tt.id, tt.parent_id))
    OR (${cu}.territory_id IS NULL AND ${cu}.salesperson_id = ${sp}))`;
}

/** SQL value: names of the salespeople covering shop `c` ("Ali, Usman"), or null. */
export function shopRepsSql(c: string = "c"): SQL {
  return sql`(SELECT string_agg(s2.name, ', ' ORDER BY s2.name) FROM salespersons s2 WHERE 'salesperson' = ANY(s2.roles) AND ${coversShop(sql`s2.id`, c)})`;
}

/** SQL value: the one active salesperson covering shop `c` (null when none or several), used to pre-fill orders. */
export function shopRepIdSql(c: string = "c"): SQL {
  return sql`(SELECT CASE WHEN count(*) = 1 THEN min(s2.id) END FROM salespersons s2
    WHERE s2.active AND 'salesperson' = ANY(s2.roles) AND ${coversShop(sql`s2.id`, c)})`;
}
