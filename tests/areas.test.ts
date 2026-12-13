import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/server", () => ({ connection: async () => {} }));
import { saveCustomer, saveSalesperson, saveTerritory, saveWarehouse } from "@/server/masters";
import { mastersList } from "@/server/queries";
import { repShops } from "@/server/rep";
import { closeDb, resetDb, seedBasics } from "./helpers";

let s: Awaited<ReturnType<typeof seedBasics>>;
const shop = (name: string, territoryId?: number) =>
  saveCustomer({ name, customerType: "Retail shop", ownerName: "Owner", phone: "0300-1234567", address: "Road", territoryId, creditLimit: "" });

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
});
afterAll(closeDb);

describe("areas are City → Sub-area", () => {
  it("a sub-area needs a city, and there is no third level", async () => {
    await expect(saveTerritory({ name: "Gulberg", level: "area" })).rejects.toThrow(/main area/i);
    const gulberg = await saveTerritory({ name: "Gulberg", level: "area", parentId: s.city.id });
    expect(gulberg.parentId).toBe(s.city.id);
    await expect(saveTerritory({ name: "Block A", level: "area", parentId: gulberg.id })).rejects.toThrow(/only be added inside a main area/);
    // A city with sub-areas can't itself become a sub-area.
    const karachi = await saveTerritory({ name: "Karachi", level: "city" });
    await expect(saveTerritory({ name: "Lahore", level: "area", parentId: karachi.id }, s.city.id)).rejects.toThrow(/has sub-areas/);
    // Saving as a city clears any parent.
    expect((await saveTerritory({ name: "Gulberg", level: "city", parentId: s.city.id }, gulberg.id)).parentId).toBeNull();
  });
});

describe("salespeople cover areas", () => {
  it("a city covers its sub-areas; a sub-area covers only itself", async () => {
    const gulberg = await saveTerritory({ name: "Gulberg", level: "area", parentId: s.city.id });
    const dha = await saveTerritory({ name: "DHA", level: "area", parentId: s.city.id });
    const inGulberg = await shop("Gulberg Mart", gulberg.id);
    await shop("DHA Store", dha.id);
    await shop("No Area Shop");

    // Ali covers the whole city (seed): the city shop + both sub-area shops.
    expect((await repShops(s.ali.id)).map((x) => x.name).sort()).toEqual(["Bilal Store", "DHA Store", "Gulberg Mart"]);

    // Sara covers only Gulberg.
    const sara = await saveSalesperson({ name: "Sara", role: "salesperson", territoryIds: [gulberg.id] });
    expect((await repShops(sara.id)).map((x) => x.id)).toEqual([inGulberg.id]);

    // The customers list shows who covers each shop.
    const rows = await mastersList("customers");
    const gm = rows.find((r) => r.id === inGulberg.id)!;
    expect(String(gm.salesperson)).toBe("Ali, Sara");
    expect((gm.rep_ids as number[]).sort()).toEqual([s.ali.id, sara.id].sort());
  });

  it("only salespeople keep areas; other roles drop them", async () => {
    const rider = await saveSalesperson({ name: "Rider", role: "delivery", territoryIds: [s.city.id] });
    expect(await repShops(rider.id)).toHaveLength(0);
    const list = await mastersList("salespersons");
    expect(list.find((r) => r.id === rider.id)?.territory_ids).toBeNull();
  });

  it("warehouses are always plain warehouses", async () => {
    const w = await saveWarehouse({ name: "Second", kind: "van" });
    expect(w.kind).toBe("godown");
  });
});

describe("stock ledger date filter", () => {
  it("filters by date without a type error", async () => {
    const { stockLedgerReport } = await import("@/server/queries");
    const r = await stockLedgerReport({ from: "2026-01-01", to: "2026-12-31", page: 1 });
    expect(r.total).toBeGreaterThanOrEqual(0);
  });
});
