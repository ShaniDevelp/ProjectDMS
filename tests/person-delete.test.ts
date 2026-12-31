import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { authDb, db } from "@/db";
import { distributors } from "@/db/schema";
import { createSession, findSessionUser } from "@/server/auth/session";
import { deletePerson, deletePersonPreview } from "@/server/auth/team";
import { createGrn, submitGrn } from "@/server/purchasing";
import { createReceipt, createSalesOrder, submitAndInvoiceSalesOrder, submitReceipt } from "@/server/selling";
import { closeDb, makeUser, resetDb, seedBasics } from "./helpers";

type Seed = Awaited<ReturnType<typeof seedBasics>>;
let s: Seed;
let tenant: number;

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
  tenant = (await authDb.select({ id: distributors.id }).from(distributors))[0].id;
});
afterAll(closeDb);

const one = async <T,>(q: ReturnType<typeof sql>) => ((await db.execute(q)).rows[0] ?? {}) as T;

describe("deleting a person with history", () => {
  it("removes their orders, bills and payments and puts stock and shop balance back", async () => {
    const admin = (await findSessionUser((await createSession((await makeUser(tenant)).id)).token))!;
    const rep = await makeUser(tenant, { role: "salesperson", roles: ["salesperson"], salespersonId: s.ali.id });

    const g = await createGrn({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 20, rate: 900 }] });
    await submitGrn(g.id);
    const mine = await createSalesOrder({ customerId: s.shop.id, salespersonId: s.ali.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 5, rate: 1000 }] });
    await submitAndInvoiceSalesOrder(mine.id);
    const rc = await createReceipt({ customerId: s.shop.id, salespersonId: s.ali.id, amount: 2000 });
    await submitReceipt(rc.id);
    // Someone else's sale to the same shop stays.
    const other = await createSalesOrder({ customerId: s.shop.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 3, rate: 1000 }] });
    await submitAndInvoiceSalesOrder(other.id);

    expect(await deletePersonPreview(admin, { employeeId: s.ali.id, userId: rep.id })).toMatchObject({ orders: 1, invoices: 1, receipts: 1, deliveries: 0 });
    await deletePerson(admin, { employeeId: s.ali.id, userId: rep.id });

    expect(await one<{ qty: number }>(sql`SELECT qty FROM stock_balances WHERE item_id = ${s.tea.id}`)).toMatchObject({ qty: 17 });
    expect(Number((await one<{ owes: string }>(sql`SELECT sum(amount) AS owes FROM party_ledger WHERE party_type = 'customer' AND party_id = ${s.shop.id}`)).owes)).toBe(3000);
    expect(await one<{ n: number }>(sql`SELECT count(*)::int AS n FROM sales_invoices`)).toMatchObject({ n: 1 });
    expect(await one<{ n: number }>(sql`SELECT count(*)::int AS n FROM sales_orders`)).toMatchObject({ n: 1 });
    expect(await one<{ n: number }>(sql`SELECT count(*)::int AS n FROM receipts`)).toMatchObject({ n: 0 });
    expect(await one<{ n: number }>(sql`SELECT count(*)::int AS n FROM salespersons WHERE id = ${s.ali.id}`)).toMatchObject({ n: 0 });
    expect(await one<{ n: number }>(sql`SELECT count(*)::int AS n FROM stock_ledger WHERE voucher_type = 'sales_invoice'`)).toMatchObject({ n: 1 });
    expect((await authDb.execute(sql`SELECT 1 FROM users WHERE id = ${rep.id}`)).rows).toHaveLength(0);
  });
});
