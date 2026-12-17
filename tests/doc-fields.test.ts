import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/features", () => ({ HEADER_FIELDS_ON: true }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
import { db, setTenantOverride } from "@/db";
import { invoiceLines, salesInvoices, stockBalances } from "@/db/schema";
import { calcHeader, calcLine, resolveColumns, type DocField } from "@/lib/doc-fields";
import { checkFormula, evalFormula } from "@/lib/formula";
import { priceLine } from "@/lib/pricing";
import {
  allFields,
  applyTemplate,
  deleteField,
  docSetup,
  exportColumns,
  fieldUsed,
  importColumns,
  layoutOf,
  resetLayout,
  saveField,
  saveLayout,
  setFieldActive,
} from "@/server/doc-fields";
import { createGrn, createPurchaseBill, createPurchaseOrder, submitGrn, submitPurchaseBill, submitPurchaseOrder } from "@/server/purchasing";
import { getDoc } from "@/server/queries";
import { billSalesOrder, createSalesInvoice, createSalesOrder, submitSalesInvoice, submitSalesOrder } from "@/server/selling";
import { taxReport } from "@/server/tax-report";
import { closeDb, newTenant, resetDb, seedBasics } from "./helpers";

type Seed = Awaited<ReturnType<typeof seedBasics>>;
let s: Seed;

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
});
afterAll(closeDb);

const SALES = ["sales_order", "sales_invoice"];
const field = (over: Record<string, unknown>) => saveField({ scope: "line", docKinds: SALES, role: "info", type: "text", config: {}, ...over });

async function stock(itemId: number, qty: number, rate = 900) {
  const g = await createGrn({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId, qty, rate }] });
  await submitGrn(g.id);
}
async function balance(itemId: number) {
  const rows = await db.select().from(stockBalances).where(eq(stockBalances.itemId, itemId));
  const b = rows.find((r) => r.warehouseId === s.godown.id);
  return { qty: Number(b?.qty ?? 0), value: Number(b?.value ?? 0) };
}

describe("formula", () => {
  it("evaluates arithmetic, comparisons and functions", () => {
    expect(evalFormula("2 + 3 * 4", {})).toBe(14);
    expect(evalFormula("(2 + 3) * 4", {})).toBe(20);
    expect(evalFormula("if(qty >= 100, net * 2 / 100, 0)", { qty: 120, net: 5000 })).toBe(100);
    expect(evalFormula("if(qty >= 100, net * 2 / 100, 0)", { qty: 10, net: 5000 })).toBe(0);
    expect(evalFormula("round(10 / 3, 2)", {})).toBe(3.33);
    expect(evalFormula("max(1, min(5, 3)) - -2", {})).toBe(5);
    expect(evalFormula("1 / 0", {})).toBe(0);
    expect(evalFormula("2 +", {})).toBe(0);
  });
  it("names unknown variables and bad syntax", () => {
    expect(checkFormula("qty * rate", ["qty", "rate"])).toBeNull();
    expect(checkFormula("qty * price", ["qty", "rate"])).toMatch(/Unknown name in formula: price/);
    expect(checkFormula("qty *", ["qty"])).toMatch(/ends too early/);
    expect(checkFormula("foo(1)", [])).toMatch(/Unknown function/);
  });
});

describe("line money", () => {
  it("with no custom columns it is exactly the built-in sales sums", () => {
    for (const x of [
      { qty: 7, tp: 123.45, discPct: 7.5, taxPct: 17, awhPct: 0.5 },
      { qty: 100, tp: 9.99, discPct: 0, taxPct: 0, awhPct: 2.5 },
    ]) {
      const a = priceLine(x);
      const b = calcLine({ qty: x.qty, rate: x.tp, discPct: x.discPct, taxPct: x.taxPct, awhPct: x.awhPct, sales: true }, [], {});
      expect([b.netRate, b.tax, b.awh, b.amount, b.rate]).toEqual([a.netRate, a.tax, a.awh, a.amount, a.rate]);
    }
  });
  it("applies discounts before taxes, then charges; commission is not added", () => {
    const F = (id: number, role: DocField["role"], type: DocField["type"], config: DocField["config"] = {}): DocField => ({
      id, key: `f${id}`, label: `F${id}`, docKinds: ["sales_invoice"], scope: "line", type, role, config, required: false, active: true,
    });
    const fields = [F(1, "discount", "percent", { base: "net" }), F(2, "tax", "percent", { base: "net" }), F(3, "charge", "money", { per: "piece" }), F(4, "commission", "percent", { base: "net" }), F(5, "info", "formula", { formula: "amount - net" })];
    const c = calcLine({ qty: 10, rate: 100, taxPct: 10, sales: true }, fields, { 1: 10, 2: 5, 3: 2, 4: 3 });
    // 1000 − 10% = 900; sale tax 90; further tax 45; charge 20 → 1055. Commission 3% of 900 = 27.
    expect(c.value).toBe(900);
    expect(c.tax).toBe(90);
    expect(c.amount).toBe(1055);
    expect(c.customs.map((x) => [x.id, x.amount])).toEqual([[1, 100], [2, 45], [3, 20], [4, 27]]);
    expect(c.values[5]).toBe(155);
  });
  it("document level: discount, then charges", () => {
    const F = (id: number, role: DocField["role"], type: DocField["type"]): DocField => ({ id, key: `h${id}`, label: `H${id}`, docKinds: ["sales_invoice"], scope: "header", type, role, config: {}, required: false, active: true });
    const h = calcHeader(10000, 10, [F(1, "discount", "percent"), F(2, "charge", "money")], { 1: 2, 2: 500 });
    expect(h.customs.map((x) => x.amount)).toEqual([200, 500]);
    expect(h.total).toBe(10300);
  });
});

describe("setting up columns", () => {
  it("checks that the type fits what the column does, formulas and lists", async () => {
    await expect(field({ label: "Bad", role: "tax", type: "text" })).rejects.toThrow(/doesn’t fit/);
    await expect(field({ label: "F", type: "formula", config: { formula: "qty * nope" } })).rejects.toThrow(/Unknown name in formula: nope/);
    await expect(field({ label: "L", type: "select", config: { options: [] } })).rejects.toThrow(/at least one choice/);
    const a = await field({ label: "Rack No." });
    const b = await field({ label: "Rack No." });
    expect([a.key, b.key]).toEqual(["rack_no", "rack_no_2"]);
    const f = await field({ label: "Weight", type: "formula", config: { formula: "qty * 2" } });
    expect(f.config.formula).toBe("qty * 2");
  });

  it("layout: rename, hide, reorder; fixed columns stay; new fields are added; reset", async () => {
    const rack = await field({ label: "Rack" });
    let cols = resolveColumns("sales_invoice", "screen", await layoutOf("sales_invoice"), await allFields());
    expect(cols[0].key).toBe("item");
    expect(cols.at(-1)!.key).toBe("amount");
    expect(cols.some((c) => c.key === `f:${rack.id}`)).toBe(true);
    const order = ["item", `f:${rack.id}`, "ctn", "pcs", "rate", "amount"];
    await saveLayout("sales_invoice", {
      screen: order.map((key) => ({ key, show: true, label: key === "rate" ? "Price" : undefined })).concat([{ key: "awh", show: false, label: undefined }, { key: "qty", show: false, label: undefined }]),
      print: [],
    });
    cols = resolveColumns("sales_invoice", "screen", await layoutOf("sales_invoice"), await allFields());
    const saved = cols.map((c) => c.key).filter((k) => order.includes(k));
    expect(saved).toEqual(order);
    expect(cols.find((c) => c.key === "rate")!.label).toBe("Price");
    expect(cols.find((c) => c.key === "awh")!.show).toBe(false);
    expect(cols.find((c) => c.key === "qty")!.show).toBe(true); // locked "shown"
    expect(cols.some((c) => c.key === "batch")).toBe(true); // not in the saved layout: added back
    await resetLayout("sales_invoice");
    expect(await layoutOf("sales_invoice")).toBeNull();
  });

  it("templates add their columns once; export → import into another business", async () => {
    await applyTemplate("fmcg");
    await applyTemplate("fmcg");
    const keys = (await allFields()).map((f) => f.key).sort();
    expect(keys).toEqual(["booker_comm", "freight", "scheme_disc", "trade_offer"]);
    expect((await layoutOf("sales_invoice"))!.screen.find((c) => c.key === "batch")!.show).toBe(false);
    const data = await exportColumns();
    const other = await newTenant("Other Distributor");
    setTenantOverride(other.id);
    await importColumns(JSON.parse(JSON.stringify(data)));
    const copied = await allFields();
    expect(copied.map((f) => f.key).sort()).toEqual(keys);
    const l = await layoutOf("sales_invoice");
    expect(l!.screen.some((c) => c.key === `f:${copied.find((f) => f.key === "trade_offer")!.id}`)).toBe(true);
  });
});

describe("documents with custom columns", () => {
  it("sales invoice: amounts, snapshot, document charge, customer type rule, required", async () => {
    await stock(s.tea.id, 100);
    const disc = await field({ label: "Scheme Disc", role: "discount", type: "percent", config: { base: "net" } });
    const further = await field({ label: "Further Tax", role: "tax", type: "percent", config: { base: "net", customerTypes: ["Wholesale"] } });
    const rack = await field({ label: "Rack", required: true });
    const freight = await saveField({ label: "Freight", scope: "header", docKinds: ["sales_invoice"], role: "charge", type: "money", config: {} });

    await expect(
      createSalesInvoice({ customerId: s.shop.id, warehouseId: s.godown.id, requireFields: true, lines: [{ itemId: s.tea.id, qty: 10, tp: 1000 }] }),
    ).rejects.toThrow(/Rack is required/);

    const inv = await createSalesInvoice({
      customerId: s.shop.id,
      warehouseId: s.godown.id,
      requireFields: true,
      custom: { [freight.id]: 300 },
      lines: [{ itemId: s.tea.id, qty: 10, tp: 1000, custom: { [disc.id]: 10, [further.id]: 4, [rack.id]: "B-2" } }],
    });
    // Retail shop: Further Tax (Wholesale only) does not apply. 10000 − 10% = 9000, + freight 300.
    const [l] = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, inv.id));
    expect(Number(l.amount)).toBe(9000);
    expect(l.charges).toEqual([{ id: disc.id, label: "Scheme Disc", role: "discount", pct: 10, amount: 1000 }]);
    expect(l.custom[String(rack.id)]).toBe("B-2");
    expect(Number(inv.total)).toBe(9300);
    expect(inv.charges).toEqual([{ id: freight.id, label: "Freight", role: "charge", pct: null, amount: 300 }]);

    // Editing the column later does not change the saved document.
    await saveField({ id: disc.id, label: "Scheme Disc", scope: "line", docKinds: SALES, role: "discount", type: "percent", config: { base: "gross" } });
    const d = await getDoc("sales_invoice", inv.id);
    expect((d!.lines[0].charges as { amount: number }[])[0].amount).toBe(1000);
    expect(d!.head.charges).toHaveLength(1);

    // Used: type can't change, can't be deleted, can be archived.
    expect(await fieldUsed(disc.id)).toBe(true);
    await expect(saveField({ id: disc.id, label: "X", scope: "line", docKinds: SALES, role: "discount", type: "money", config: {} })).rejects.toThrow(/already used/);
    await expect(deleteField(disc.id)).rejects.toThrow(/Archive it instead/);
    await setFieldActive(disc.id, false);
    expect((await docSetup("sales_invoice")).fields.find((f) => f.id === disc.id)!.active).toBe(false);

    await submitSalesInvoice(inv.id);
    const r = await taxReport("", "");
    expect(r.items.find((i) => i.label === "Scheme Disc")!.amount).toBe(1000);
    expect(r.items.find((i) => i.label === "Freight")!.amount).toBe(300);
  });

  it("order → invoice carries the values; a fixed document charge only goes on the first invoice; free qty columns ship once", async () => {
    await stock(s.tea.id, 100);
    const to = await field({ label: "Trade Offer", role: "discount", type: "money", config: { per: "piece" } });
    const extra = await field({ label: "Scheme pcs", role: "free_qty", type: "int" });
    const freight = await saveField({ label: "Freight", scope: "header", docKinds: SALES, role: "charge", type: "money", config: {} });
    const so = await createSalesOrder({
      customerId: s.shop.id,
      warehouseId: s.godown.id,
      custom: { [freight.id]: 200 },
      lines: [{ itemId: s.tea.id, qty: 20, tp: 1000, bonusQty: 1, custom: { [to.id]: 50, [extra.id]: 2 } }],
    });
    expect(Number(so.total)).toBe(20 * 950 + 200);
    await submitSalesOrder(so.id);
    // Bill half by hand, then the rest automatically.
    const [sl] = (await getDoc("sales_order", so.id))!.lines;
    const first = await createSalesInvoice({ customerId: s.shop.id, soId: so.id, warehouseId: s.godown.id, lines: [{ soLineId: sl.id, itemId: s.tea.id, qty: 10 }] });
    expect(Number(first.total)).toBe(10 * 950 + 200);
    await submitSalesInvoice(first.id);
    const rest = await billSalesOrder(so.id);
    const second = (await db.select().from(salesInvoices).where(eq(salesInvoices.id, rest.invoice!.id)))[0];
    expect(Number(second.total)).toBe(10 * 950);
    // Bonus 1 + 2 scheme pcs = 3 extra pieces in total, not counted twice.
    const sold = (await db.select().from(invoiceLines)).reduce((t, l) => t + l.qty + l.bonusQty, 0);
    expect(sold).toBe(23);
    expect((await balance(s.tea.id)).qty).toBe(100 - 23);
  });

  it("purchases: order → goods receipt → bill carry the values; stock costs what the line costs", async () => {
    const freightPc = await saveField({ label: "Freight / pc", scope: "line", docKinds: ["purchase_order", "grn", "purchase_bill"], role: "charge", type: "money", config: { per: "piece" } });
    const po = await createPurchaseOrder({ supplierId: s.supplier.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 10, rate: 900, discPct: 10, custom: { [freightPc.id]: 5 } }] });
    expect(Number(po.total)).toBe(10 * 810 + 50);
    await submitPurchaseOrder(po.id);
    const [pl] = (await getDoc("purchase_order", po.id))!.lines;
    const g = await createGrn({ supplierId: s.supplier.id, warehouseId: s.godown.id, poId: po.id, lines: [{ poLineId: pl.id, itemId: s.tea.id, qty: 10, rate: 900, discPct: 10 }] });
    expect(Number(g.total)).toBe(8150);
    await submitGrn(g.id);
    expect(await balance(s.tea.id)).toEqual({ qty: 10, value: 8150 });
    const [gl] = (await getDoc("grn", g.id))!.lines;
    const b = await createPurchaseBill({ supplierId: s.supplier.id, grnId: g.id, lines: [{ grnLineId: gl.id, qty: 10, rate: 900, discPct: 10 }] });
    expect(Number(b.total)).toBe(8150);
    await submitPurchaseBill(b.id);
    const r = await taxReport("", "");
    expect(r.items.find((i) => i.side === "purchases" && i.label === "Freight / pc")!.amount).toBe(50);
  });

  it("commission shows per salesperson", async () => {
    await stock(s.tea.id, 50);
    await saveField({ label: "Booker Comm", scope: "line", docKinds: ["sales_invoice"], role: "commission", type: "percent", config: { base: "net", default: 2 } });
    const inv = await createSalesInvoice({ customerId: s.shop.id, salespersonId: s.ali.id, warehouseId: s.godown.id, lines: [{ itemId: s.tea.id, qty: 10, tp: 1000 }] });
    expect(Number(inv.total)).toBe(10000);
    await submitSalesInvoice(inv.id);
    const r = await taxReport("", "");
    expect(r.commission).toEqual([{ salesperson: "Ali", invoices: 1, sales: 10000, commission: 200 }]);
  });
});
