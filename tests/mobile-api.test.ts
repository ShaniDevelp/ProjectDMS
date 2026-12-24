import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authDb, setTenantOverride } from "@/db";
import { distributors, sessions } from "@/db/schema";
import { closeDb, makeUser, resetDb, seedBasics } from "./helpers";

// The app sends `Authorization: Bearer <token>` and no cookie.
const req = vi.hoisted(() => ({ bearer: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set() {}, delete() {} }),
  headers: async () => new Headers(req.bearer ? { authorization: `Bearer ${req.bearer}` } : {}),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));

import { POST as login } from "@/app/api/m/login/route";
import { POST as logout } from "@/app/api/m/logout/route";
import { GET as me } from "@/app/api/m/me/route";
import { POST as pushToken } from "@/app/api/m/push-token/route";
import { GET as options } from "@/app/api/m/rep/options/route";
import { GET as orders, POST as newOrder } from "@/app/api/m/rep/orders/route";
import { GET as order } from "@/app/api/m/rep/orders/[id]/route";
import { GET as stops } from "@/app/api/m/delivery/stops/route";
import { POST as switchRole } from "@/app/api/m/switch-role/route";
import { POST as newItem } from "@/app/api/m/rep/items/route";
import { GET as appVersion } from "@/app/api/m/app-version/route";
import { compareVersions } from "@/lib/app-release";
import { pushToAllApps, pushToUser } from "@/server/push";

const PASSWORD = "correct horse battery";
const post = (data: unknown) => new Request("http://x/api", { method: "POST", body: JSON.stringify(data), headers: { "content-type": "application/json" } });
const ctx = (id: number) => ({ params: Promise.resolve({ id: String(id) }) }) as never;
const read = async (res: Response) => ({ status: res.status, data: await res.json() });

let s: Awaited<ReturnType<typeof seedBasics>>;
let repEmail: string;
let driverEmail: string;
let adminEmail: string;

beforeEach(async () => {
  await resetDb();
  s = await seedBasics();
  const [d] = await authDb.select().from(distributors);
  repEmail = (await makeUser(d.id, { role: "salesperson", roles: ["salesperson"], salespersonId: s.ali.id })).email!;
  driverEmail = (await makeUser(d.id, { role: "delivery", roles: ["delivery"] })).email!;
  adminEmail = (await makeUser(d.id)).email!;
  setTenantOverride(null);
  req.bearer = undefined;
});
afterEach(() => vi.unstubAllGlobals());
afterAll(closeDb);

const signIn = async (email: string) => {
  const r = await read(await login(post({ email, password: PASSWORD })));
  expect(r.status).toBe(200);
  req.bearer = r.data.token;
  return r.data as { token: string; role: string };
};

describe("mobile app API", () => {
  it("signs a salesperson in with a bearer token and serves only their data", async () => {
    expect((await me()).status).toBe(401);
    expect((await signIn(repEmail)).role).toBe("salesperson");
    expect((await read(await me())).data).toMatchObject({ role: "salesperson", business: expect.any(String) });

    const opts = (await read(await options())).data;
    expect(opts.shops.map((x: { id: number }) => x.id)).toContain(s.shop.id);
    expect(opts.items.find((i: { id: number }) => i.id === s.tea.id)).toMatchObject({ rate: 1000, pcsPerCarton: 12 });

    const here = { type: "gps", lat: 31.520412, lng: 74.358749, accuracy: 15, capturedAt: Date.now() };
    const made = await read(await newOrder(post({ customerId: s.shop.id, location: here, lines: [{ itemId: s.tea.id, qty: 12 }] })));
    expect(made).toMatchObject({ status: 200, data: { id: expect.any(Number), no: expect.any(String) } });
    expect((await read(await orders())).data).toHaveLength(1);
    expect((await read(await order(new Request("http://x"), ctx(made.data.id)))).data).toMatchObject({ total: 12000, lines: [{ qty: 12 }] });
    expect((await order(new Request("http://x"), ctx(999999))).status).toBe(404);

    // Bad input comes back as a readable 400.
    expect(await read(await newOrder(post({ customerId: s.shop.id, location: here, lines: [] })))).toMatchObject({ status: 400, data: { error: expect.any(String) } });
    // Not a delivery man.
    expect((await stops()).status).toBe(403);
  });

  it("switches a two-role login between salesperson and delivery", async () => {
    const [d] = await authDb.select().from(distributors);
    const both = (await makeUser(d.id, { role: "salesperson", roles: ["salesperson", "delivery"], salespersonId: s.ali.id })).email;
    expect((await read(await login(post({ email: both, password: PASSWORD })))).data).toEqual({ choose: ["salesperson", "delivery"] });
    const r = await read(await login(post({ email: both, password: PASSWORD, role: "salesperson" })));
    req.bearer = r.data.token;
    expect((await stops()).status).toBe(403);

    expect(await read(await switchRole(post({ role: "delivery" })))).toEqual({ status: 200, data: { role: "delivery" } });
    expect((await read(await me())).data.role).toBe("delivery");
    expect((await stops()).status).toBe(200);
    expect((await options()).status).toBe(403);

    // Not one of this login's roles.
    expect((await switchRole(post({ role: "admin" }))).status).toBe(400);
    expect((await read(await switchRole(post({ role: "salesperson" })))).data.role).toBe("salesperson");
    expect((await options()).status).toBe(200);
  });

  it("gives the order screen the website's columns and books bonus, T.P and taxes", async () => {
    await signIn(repEmail);
    const opts = (await read(await options())).data;
    expect(opts.columns.map((c: { key: string }) => c.key)).toEqual(["ctn", "pcs", "bonus", "rate", "disc", "net_rate", "tax", "awh", "qty", "amount"]);
    expect(opts.warehouses.map((w: { id: number }) => w.id)).toContain(s.godown.id);

    const here = { type: "gps", lat: 31.520412, lng: 74.358749, accuracy: 15, capturedAt: Date.now() };
    const made = await read(
      await newOrder(
        post({
          customerId: s.shop.id,
          warehouseId: s.godown.id,
          location: here,
          lines: [{ itemId: s.tea.id, qty: 12, tp: 900, discPct: 10, taxPct: 17, awhPct: 0.5, bonusQty: 2 }],
        }),
      ),
    );
    expect(made.status).toBe(200);
    // 12 × 900 less 10% = 9,720; + 17% tax 1,652.40; + 0.5% AWH on both 56.86.
    expect((await read(await order(new Request("http://x"), ctx(made.data.id)))).data).toMatchObject({ total: 11429.26 });
  });

  it("lets a salesperson add a new item and order it", async () => {
    await signIn(repEmail);
    const item = await read(await newItem(post({ name: "Ivax 2gm", genericName: "Ceftriaxone", pcsPerCarton: 10, sellRate: 250, hasBatch: true })));
    expect(item).toMatchObject({ status: 200, data: { id: expect.any(Number), name: "Ivax 2gm", genericName: "Ceftriaxone", pcsPerCarton: 10, rate: 250 } });
    expect((await read(await options())).data.items.map((i: { id: number }) => i.id)).toContain(item.data.id);
    expect((await newItem(post({ name: "" }))).status).toBe(400);

    const here = { type: "gps", lat: 31.520412, lng: 74.358749, accuracy: 15, capturedAt: Date.now() };
    const made = await read(await newOrder(post({ customerId: s.shop.id, location: here, lines: [{ itemId: item.data.id, qty: 10 }] })));
    expect((await read(await order(new Request("http://x"), ctx(made.data.id)))).data).toMatchObject({ total: 2500 });
    // Not for delivery men.
    req.bearer = undefined;
    await signIn(driverEmail);
    expect((await newItem(post({ name: "X" }))).status).toBe(403);
  });

  it("keeps admins out and lets a delivery man see his stops", async () => {
    expect((await login(post({ email: adminEmail, password: PASSWORD }))).status).toBe(400);
    await signIn(driverEmail);
    expect((await read(await stops())).data).toMatchObject({ open: [], done: [], started: false });
    expect((await options()).status).toBe(403);
  });

  it("remembers the phone's push token, pushes to it, and forgets it at sign-out", async () => {
    await signIn(driverEmail);
    expect((await pushToken(post({ token: "not-a-token" }))).status).toBe(400);
    expect((await pushToken(post({ token: "ExponentPushToken[abc123]" }))).status).toBe(200);
    const [row] = await authDb.select().from(sessions).where(eq(sessions.pushToken, "ExponentPushToken[abc123]"));
    expect(row).toBeTruthy();

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: [{ status: "ok" }] })));
    vi.stubGlobal("fetch", fetchMock);
    await pushToUser(row.userId, { title: "New delivery", body: "Bilal Store", href: "/delivery" });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual([
      { to: "ExponentPushToken[abc123]", title: "New delivery", body: "Bilal Store", data: { href: "/delivery" }, sound: "default" },
    ]);

    await logout();
    expect((await me()).status).toBe(401);
    expect(await authDb.select().from(sessions).where(eq(sessions.pushToken, "ExponentPushToken[abc123]"))).toHaveLength(0);
  });

  it("tells every signed-in phone about a new version, forgetting phones that are gone", async () => {
    await signIn(driverEmail);
    await pushToken(post({ token: "ExponentPushToken[one]" }));
    await signIn(repEmail);
    await pushToken(post({ token: "ExponentPushToken[two]" }));
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ data: [{ status: "ok" }, { status: "error", details: { error: "DeviceNotRegistered" } }] })),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect(await pushToAllApps({ title: "Bayyan update", body: "Version 1.1.0 is ready" })).toBe(2);
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { to: string }[];
    expect(sent.map((m) => m.to).sort()).toEqual(["ExponentPushToken[one]", "ExponentPushToken[two]"]);
    expect(await authDb.select().from(sessions).where(eq(sessions.pushToken, sent[1].to))).toHaveLength(0);
  });

  it("tells the app whether a newer APK is out, without sign-in", async () => {
    vi.stubEnv("APK_URL", "https://example.com/bayyan-1.2.0.apk");
    vi.stubEnv("APK_VERSION", "v1.2.0");
    vi.stubEnv("APK_MIN_VERSION", "1.1.0");
    const ask = async (v: string) => (await read(await appVersion(new Request(`http://x/api/m/app-version?v=${v}`)))).data;
    expect(await ask("1.0.0")).toEqual({ latest: "1.2.0", min: "1.1.0", url: "https://example.com/bayyan-1.2.0.apk", update: true, required: true });
    expect(await ask("1.1.0")).toMatchObject({ update: true, required: false });
    expect(await ask("1.2.0")).toMatchObject({ update: false, required: false });
    expect(await ask("junk")).toMatchObject({ update: false, required: false });
    vi.unstubAllEnvs();
    expect(await ask("1.0.0")).toMatchObject({ latest: "1.1.0", update: true, required: false, url: expect.stringMatching(/^https:\/\/github\.com\/.+\.apk$/) });
    expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
  });
});
