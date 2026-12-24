import "dotenv/config";
import { Pool } from "pg";

/**
 * Records a payment: npm run billing:activate -- <distributorId> <months> <starter|growth|scale>
 * Extends "paid until" by that many months from today, or from the current paid-until date if it is still ahead.
 */
const [idArg, monthsArg, planArg] = process.argv.slice(2);
const id = Number(idArg);
const months = Number(monthsArg);
const plan = planArg;
if (!Number.isInteger(id) || !Number.isInteger(months) || months < 1 || !["starter", "growth", "scale"].includes(plan)) {
  console.error("Usage: npm run billing:activate -- <distributorId> <months> <starter|growth|scale>");
  process.exit(1);
}
const pool = new Pool({ connectionString: process.env.ADMIN_DATABASE_URL || process.env.DATABASE_URL });
const { rows } = await pool.query(
  `UPDATE distributors
      SET paid_until = (GREATEST(coalesce(paid_until, current_date), current_date) + make_interval(months => $2))::date,
          plan = $3
    WHERE id = $1
    RETURNING name, paid_until, plan`,
  [id, months, plan],
);
if (!rows[0]) console.error(`No distributor with id ${id}`);
else console.log(`${rows[0].name}: paid until ${new Date(rows[0].paid_until).toLocaleDateString("en-GB")}, plan ${rows[0].plan}`);
await pool.end();
