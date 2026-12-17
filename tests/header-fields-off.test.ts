import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
import { applyTemplate, allFields, fieldsOf, saveField } from "@/server/doc-fields";
import { closeDb, resetDb, seedBasics } from "./helpers";

beforeEach(async () => {
  await resetDb();
  await seedBasics();
});
afterAll(closeDb);

describe("document fields switched off", () => {
  it("only item columns can be made; old document fields are ignored", async () => {
    await expect(saveField({ label: "Freight", scope: "header", docKinds: ["sales_invoice"], role: "charge", type: "money", config: {} })).rejects.toThrow(/Only item columns/);
    await saveField({ label: "Rack", scope: "line", docKinds: ["sales_invoice"], role: "info", type: "text", config: {} });
    await applyTemplate("fmcg");
    const keys = (await allFields()).map((f) => f.key);
    expect(keys).not.toContain("freight");
    expect(keys).toContain("trade_offer");
    expect((await fieldsOf("sales_invoice", "header")).length).toBe(0);
  });
});
