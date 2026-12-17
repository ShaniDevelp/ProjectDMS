import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDocAction } from "@/app/actions";
import { createRepOrderAction } from "@/app/rep-actions";
import { authDb, db, setTenantOverride } from "@/db";
import { activityLog, distributors, salesOrders, soLines } from "@/db/schema";
import { repMayVisit } from "@/lib/roles";
import { activityAfter, latestActivity } from "@/server/activity";
import { repDashboard, repFormOptions, repOrder, repOrders, repShops } from "@/server/rep";
import { saveCustomer, saveSalesperson, saveTerritory } from "@/server/masters";
import { closeDb, makeUser, resetDb, seedBasics, tokenFor } from "./helpers";

const shopData = { customerType: "Retail shop", ownerName: "Owner", phone: "0300-1234567", address: "Main Road" };

const jar = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (jar.token && n === "dms_session" ? { name: n, value: jar.token } : undefined), set() {}, delete() {} }),
  headers: async () => new Headers(),
}));
// Queries wait for a web request before reading; there is none in a test.
vi.mock("next/server", () => ({ connection: async () => {} }));

type Seed = Awaited<ReturnType<typeof seedBasics>>;
let s: Seed;
let zed: { id: number };
let zedShop: { id: number };
let adminToken: string;
let repToken: string;
let adminId: number;
let repId: number;

/** A fresh GPS reading in Lahore. */
const here = (over: Record<string, unknown> = {}) => ({ type: "gps", lat: 31.520412, lng: 74.358749, accuracy: 15, capturedAt: Date.now(), ...over });

const lines = (qty = 12) => [{ itemId: String(s.tea.id), qty, rate: "1" }]; // rate is ignored by the server

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
  // Zed covers another city; shops belong to whoever covers their area.
  const karachi = await saveTerritory({ name: "Karachi", level: "city" });
  zed = await saveSalesperson({ name: "Zed", role: "salesperson", territoryIds: [karachi.id] });
  zedShop = await saveCustomer({ ...shopData, name: "Zed's Shop", territoryId: karachi.id, creditLimit: 100000, creditDays: 7 });
  const [d] = await authDb.select().from(distributors);
  adminId = (await makeUser(d.id)).id;
  adminToken = await tokenFor(adminId);
  repId = (await makeUser(d.id, { role: "salesperson", name: "Ali Khan", salespersonId: s.ali.id })).id;
  repToken = await tokenFor(repId);
  jar.token = repToken;
  setTenantOverride(null);
});
afterAll(closeDb);

describe("salesperson books an order", () => {
  it("creates a confirmed order for their own shop, at the item's price, and the admin is notified", async () => {
    const res = await createRepOrderAction({ location: here(), customerId: String(s.shop.id), remarks: "deliver Friday", lines: lines(12) });
    expect(res).toEqual({ ok: true, id: expect.any(Number) });

    const [so] = await db.select().from(salesOrders);
    expect(so.status).toBe("submitted");
    expect(so.salespersonId).toBe(s.ali.id);
    expect(so.customerId).toBe(s.shop.id);
    const [l] = await db.select().from(soLines);
    expect(Number(l.rate)).toBe(1000); // sent "1", priced from the item
    expect(Number(so.total)).toBe(12000);

    const feed = await latestActivity(5);
    expect(feed.unread).toBe(1);
    expect(feed.items[0]).toMatchObject({ actor: "Ali Khan", action: "submitted", entityKind: "sales_order", ref: so.no });
    expect(feed.items[0].note).toMatch(/salesperson/i);
  });

  it("shows up in the admin's live feed, but not in the salesperson's own", async () => {
    await createRepOrderAction({ location: here(), customerId: String(s.shop.id), lines: lines(12) });
    const [row] = await db.select().from(activityLog);
    expect(row.actorId).toBe(repId);
    expect(await activityAfter(0, adminId)).toMatchObject([{ actor: "Ali Khan", action: "submitted", entityKind: "sales_order" }]);
    expect(await activityAfter(0, repId)).toHaveLength(0);
    expect(await activityAfter(row.id, adminId)).toHaveLength(0);
  });

  it("refuses another salesperson's shop, and nothing is saved", async () => {
    const res = await createRepOrderAction({ location: here(), customerId: String(zedShop.id), lines: lines() });
    expect(res).toEqual({ ok: false, error: "That shop is not on your list" });
    expect(await db.select().from(salesOrders)).toHaveLength(0);
  });

  it("leaves no half-saved order when the credit check fails", async () => {
    const tight = await saveCustomer({ ...shopData, name: "Tiny Shop", territoryId: s.city.id, creditLimit: 500, creditDays: 7 });
    const res = await createRepOrderAction({ location: here(), customerId: String(tight.id), lines: lines(12) });
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toMatch(/credit limit/i);
    expect(await db.select().from(salesOrders)).toHaveLength(0);
    expect(await db.select().from(activityLog)).toHaveLength(0);
  });

  it("rejects an empty order and bad quantities", async () => {
    expect((await createRepOrderAction({ location: here(), customerId: String(s.shop.id), lines: [] })).ok).toBe(false);
    expect((await createRepOrderAction({ location: here(), customerId: String(s.shop.id), lines: lines(0) })).ok).toBe(false);
  });

  it("is for salespeople only: admins and signed-out callers are refused", async () => {
    jar.token = adminToken;
    expect(await createRepOrderAction({ location: here(), customerId: String(s.shop.id), lines: lines() })).toEqual({ ok: false, error: "You are not allowed to do that" });
    jar.token = undefined;
    expect(await createRepOrderAction({ location: here(), customerId: String(s.shop.id), lines: lines() })).toEqual({ ok: false, error: "Please sign in" });
    expect(await db.select().from(salesOrders)).toHaveLength(0);
  });

  it("a salesperson cannot call the admin document actions", async () => {
    const res = await createDocAction("sales_invoice", { customerId: String(s.shop.id), warehouseId: String(s.godown.id), lines: [] }, true);
    expect(res).toEqual({ ok: false, error: "You are not allowed to do that" });
  });

  it("a login not linked to a salesperson profile gets a clear message", async () => {
    const [d] = await authDb.select().from(distributors);
    jar.token = await tokenFor((await makeUser(d.id, { role: "salesperson", name: "Unlinked" })).id);
    const res = await createRepOrderAction({ location: here(), customerId: String(s.shop.id), lines: lines() });
    expect(!res.ok && res.error).toMatch(/not linked/i);
  });
});

describe("salesperson only sees their own data", () => {
  beforeEach(async () => {
    // One order each (admin books Zed's, Ali books his own).
    jar.token = adminToken;
    await createDocAction(
      "sales_order",
      { customerId: String(zedShop.id), salespersonId: String(zed.id), warehouseId: String(s.godown.id), lines: [{ itemId: String(s.oil.id), qty: 4, rate: "2800" }] },
      true,
    );
    jar.token = repToken;
    await createRepOrderAction({ location: here(), customerId: String(s.shop.id), lines: lines(12) });
  });

  it("lists, details, dashboard and shops are pinned to the rep", async () => {
    const mine = await repOrders(s.ali.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].party).toBe("Bilal Store");

    const theirs = await repOrders(zed.id);
    expect(theirs).toHaveLength(1);
    expect(await repOrder(s.ali.id, theirs[0].id)).toBeNull(); // someone else's order does not exist for Ali
    expect((await repOrder(s.ali.id, mine[0].id))?.lines).toHaveLength(1);

    const d = await repDashboard(s.ali.id);
    expect(d.bookedMonth).toBe(12000);
    expect(d.ordersMonth).toBe(1);
    expect(d.toDeliver).toBe(1);
    expect(d.shops).toBe(1);
    expect(d.topShops.map((x) => x.name)).toEqual(["Bilal Store"]);

    expect((await repShops(s.ali.id)).map((x) => x.name)).toEqual(["Bilal Store"]);
  });

  it("form options carry no cost prices, suppliers or other reps' shops", async () => {
    const o = await repFormOptions(s.ali.id, { name: "Ali Khan" });
    expect(o.customers.map((c) => c.name)).toEqual(["Bilal Store"]);
    expect(o.suppliers).toEqual([]);
    expect(o.items.every((i) => i.buy_rate === 0)).toBe(true);
    expect(o.items.find((i) => i.id === s.tea.id)?.sell_rate).toBe(1000);
  });
});

describe("where a salesperson may go", () => {
  it("only the rep screens and the account page", () => {
    for (const p of ["/rep", "/rep/orders", "/rep/orders/new", "/rep/orders/4", "/account"]) expect(repMayVisit(p)).toBe(true);
    for (const p of ["/", "/docs/sales_invoice", "/masters/customers", "/reports/sales", "/team", "/repair", "/api/docs/sales_invoice/1"]) expect(repMayVisit(p)).toBe(false);
  });
});

describe("salesperson adds a shop or an item", () => {
  it("adds a shop in their own area (cash only), refuses another rep's area, and adds an item without a cost", async () => {
    const { saveRepMasterAction } = await import("@/app/rep-actions");
    const res = await saveRepMasterAction("customers", { ...shopData, name: "New Corner Shop", territoryId: String(s.city.id), creditLimit: 999999 });
    expect(res.ok).toBe(true);
    const mine = await repShops(s.ali.id);
    const added = mine.find((x) => x.name === "New Corner Shop");
    expect(added).toBeTruthy();
    expect(added!.creditLimit).toBe(0); // credit terms are the admin's call

    const other = await saveRepMasterAction("customers", { ...shopData, name: "Sneaky Shop", territoryId: String(zedShop && (await repFormOptions(zed.id, { name: "Zed" })).territories[0]?.id) });
    expect(other).toEqual({ ok: false, error: expect.stringMatching(/your own areas/) });

    const item = await saveRepMasterAction("items", { name: "Panadol 500mg", genericName: "Paracetamol", pcsPerCarton: "10", sellRate: "25", buyRate: "999" });
    expect(item.ok).toBe(true);
    const row = (item as { row: Record<string, unknown> }).row;
    expect(Number(row.sellRate)).toBe(25);
    expect(Number(row.buyRate)).toBe(0); // cost price stays with the admin
    expect(row.hasBatch).toBe(true);

    jar.token = adminToken;
    expect(await saveRepMasterAction("items", { name: "X" })).toEqual({ ok: false, error: "You are not allowed to do that" });
  });
});

describe("salesperson order has the admin's line options", () => {
  it("keeps T.P, discount, bonus and warehouse, and is not invoiced", async () => {
    const res = await createRepOrderAction({
      location: here(),
      customerId: String(s.shop.id),
      warehouseId: String(s.van.id),
      lines: [{ itemId: String(s.tea.id), qty: "10", tp: "900", discPct: "10", bonusQty: "1" }],
    });
    expect(res.ok).toBe(true);
    const [so] = await db.select().from(salesOrders);
    expect(so.warehouseId).toBe(s.van.id);
    expect(Number(so.total)).toBe(8100); // 10 × (900 − 10%)
    const [l] = await db.select().from(soLines);
    expect(l.bonusQty).toBe(1);
    expect(Number(l.discPct)).toBe(10);
    const inv = await db.execute(sql`SELECT count(*)::int AS n FROM sales_invoices`);
    expect(inv.rows[0].n).toBe(0); // the admin makes the invoice
  });
});

describe("order location", () => {
  const order = (location: unknown, customerId = s.shop.id) => createRepOrderAction({ customerId: String(customerId), lines: lines(), location });
  const lastSo = async () => (await db.select().from(salesOrders).orderBy(sql`id DESC`).limit(1))[0];

  it("is required, and a GPS reading must be fresh, accurate and in Pakistan", async () => {
    expect(await order(undefined)).toMatchObject({ ok: false, error: expect.stringMatching(/Add the order location/) });
    expect(await order(here({ capturedAt: Date.now() - 3 * 60_000 }))).toMatchObject({ ok: false, error: expect.stringMatching(/too old/) });
    expect(await order(here({ capturedAt: Date.now() + 5 * 60_000 }))).toMatchObject({ ok: false, error: expect.stringMatching(/date and time/) });
    expect(await order(here({ accuracy: 250 }))).toMatchObject({ ok: false, error: expect.stringMatching(/not accurate enough \(±250 m\)/) });
    expect(await order(here({ lat: 51.5, lng: -0.12 }))).toMatchObject({ ok: false, error: expect.stringMatching(/outside Pakistan/) });
    expect(await order({ type: "manual", text: " " })).toMatchObject({ ok: false, error: expect.stringMatching(/Type the location/) });
    expect((await db.select().from(salesOrders)).length).toBe(0); // nothing left behind
  });

  it("saves the GPS point, pins the shop on the first order and flags orders far from it", async () => {
    expect((await order(here())).ok).toBe(true);
    const so = await lastSo();
    expect(so).toMatchObject({ locType: "gps", lat: "31.520412", lng: "74.358749", locAccuracyM: 15, locFlag: null });
    const shop = await db.execute(sql`SELECT lat, lng FROM customers WHERE id = ${s.shop.id}`);
    expect(shop.rows[0]).toEqual({ lat: "31.520412", lng: "74.358749" });

    // ~50 m away: fine. ~1.1 km away: flagged, but still placed.
    expect((await order(here({ lat: 31.520812, lng: 74.358949 }))).ok).toBe(true);
    expect((await lastSo()).locFlag).toBeNull();
    expect((await order(here({ lat: 31.530412, lng: 74.358749 }))).ok).toBe(true);
    expect((await lastSo()).locFlag).toMatch(/Far from shop \(1\.1 km\)/);
    // The shop keeps its first location.
    expect((await db.execute(sql`SELECT lat FROM customers WHERE id = ${s.shop.id}`)).rows[0].lat).toBe("31.520412");
  });

  it("flags made-up looking points and repeats, and keeps typed locations as manual", async () => {
    expect((await order(here({ lat: 31.52, lng: 74.358 }))).ok).toBe(true);
    expect((await lastSo()).locFlag).toMatch(/round numbers/);
    // A flagged reading does not pin the shop.
    expect((await db.execute(sql`SELECT lat FROM customers WHERE id = ${s.shop.id}`)).rows[0].lat).toBeNull();

    expect((await order(here({ lat: 31.523456, lng: 74.351234 }))).ok).toBe(true);
    expect((await order(here({ lat: 31.523456, lng: 74.351234 }))).ok).toBe(true);
    expect((await lastSo()).locFlag).toMatch(/same point as the last order/);

    expect((await order({ type: "manual", text: "Near Data Darbar, shop 4" })).ok).toBe(true);
    expect(await lastSo()).toMatchObject({ locType: "manual", locText: "Near Data Darbar, shop 4", lat: null, locFlag: null });
  });
});
