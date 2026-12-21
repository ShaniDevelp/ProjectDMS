import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
import { saveItem } from "@/server/masters";
import { mastersList } from "@/server/queries";
import { closeDb, resetDb, seedBasics } from "./helpers";

let s: Awaited<ReturnType<typeof seedBasics>>;
beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
});
afterAll(closeDb);

describe("item supplier", () => {
  it("saves the supplier, Other when none, and keeps it when an edit leaves it out", async () => {
    const a = await saveItem({ name: "Panadol", supplierId: String(s.supplier.id) });
    expect(a.supplierId).toBe(s.supplier.id);
    const b = await saveItem({ name: "Brufen" }); // salesperson: no supplier field
    expect(b.supplierId).toBeNull();
    const c = await saveItem({ name: "Disprin", supplierId: "" });
    expect(c.supplierId).toBeNull();
    const a2 = await saveItem({ name: "Panadol 500" }, a.id);
    expect(a2.supplierId).toBe(s.supplier.id);
    await expect(saveItem({ name: "X", supplierId: 999999 })).rejects.toThrow(/no longer exists/);
    const rows = await mastersList("items");
    expect(rows.find((r) => r.id === a.id)!.supplier_name).toBe(s.supplier.name);
  });
});
