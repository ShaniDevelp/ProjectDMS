import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import { NewItemSheet } from "@/components/new-item";
import { Picker } from "@/components/picker";
import { Button, C, Card, Chips, ErrorBox, ErrorView, Field, Input, Loading, Muted, Page, Row, Title } from "@/components/ui";
import { useLoad } from "@/hooks/use-load";
import { api } from "@/lib/api";
import { money, qty } from "@/lib/format";
import type { OrderOptions } from "@/lib/types";

type Item = OrderOptions["items"][number];
type Line = { key: number; item: Item; ctn: string; pcs: string; bonus: string; rate: string; disc: string; tax: string; awh: string };
type Gps = { lat: number; lng: number; accuracy: number; capturedAt: number };
type LineKey = "ctn" | "pcs" | "bonus" | "rate" | "disc" | "tax" | "awh";

let keySeq = 1;
const digits = (v: string) => v.replace(/\D/g, "");
const decimal = (v: string) => v.replace(/[^\d.]/g, "");
const round2 = (v: number) => Math.round(v * 100) / 100;
const round4 = (v: number) => Math.round(v * 10000) / 10000;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const piecesOf = (l: Line) => (Number(l.ctn) || 0) * l.item.pcsPerCarton + (Number(l.pcs) || 0);
const outOf = (l: Line) => piecesOf(l) + (Number(l.bonus) || 0);

/** Same sum as the website's order form: T.P less discount, then sale tax, then AWH tax on top of both. */
function calc(l: Line) {
  const q = piecesOf(l);
  const rate = Number(l.rate) || 0;
  const netRate = round4(rate * (1 - Math.min(100, Number(l.disc) || 0) / 100));
  const value = round2(q * netRate);
  const tax = round2((value * (Number(l.tax) || 0)) / 100);
  const awh = round2(((value + tax) * (Number(l.awh) || 0)) / 100);
  return { netRate, tax, awh, amount: round2(value + tax + awh) };
}

/** Readings older than this are taken again before sending (the server refuses ones over 2 minutes). */
const FRESH_MS = 90_000;
const DEFAULT_COLS: OrderOptions["columns"] = [
  { key: "ctn", label: "Ctn", show: true },
  { key: "pcs", label: "Pcs", show: true },
  { key: "rate", label: "T.P / pc", show: true },
  { key: "qty", label: "Total Stock", show: true },
  { key: "amount", label: "Net Amount", show: true },
];

export default function NewOrder() {
  const params = useLocalSearchParams<{ shop?: string }>();
  const { data: o, error, reload } = useLoad<OrderOptions>("/rep/options");
  const [shopId, setShopId] = useState<number | null>(params.shop ? Number(params.shop) : null);
  const [whId, setWhId] = useState<string | null>(null);
  const [date, setDate] = useState(today);
  const [lines, setLines] = useState<Line[]>([]);
  const [remarks, setRemarks] = useState("");
  const [pick, setPick] = useState<"shop" | "item" | null>(null);
  /** Name typed in the item search when "+ New item" was tapped; null while the form is closed. */
  const [newItem, setNewItem] = useState<string | null>(null);
  const [added, setAdded] = useState<Item[]>([]);
  const [gps, setGps] = useState<Gps | null>(null);
  const [gpsState, setGpsState] = useState<"reading" | "ok" | "denied" | "failed">("reading");
  const [manual, setManual] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Takes a reading. The first one starts on its own; "refresh" shows "Reading GPS…" again. */
  const readGps = useCallback(async (): Promise<Gps | null> => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setGpsState("denied");
        return null;
      }
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy ?? 999, capturedAt: p.timestamp };
      setGps(fix);
      setGpsState("ok");
      return fix;
    } catch {
      setGpsState("failed");
      return null;
    }
  }, []);
  useEffect(() => {
    // First reading when the screen opens; state is set when the phone answers.
    let live = true;
    void Location.requestForegroundPermissionsAsync().then(() => (live ? readGps() : null));
    return () => {
      live = false;
    };
  }, [readGps]);

  const shop = o?.shops.find((x) => x.id === shopId) ?? null;
  // The warehouse picked, else the main godown (the server does the same).
  const whs = o?.warehouses ?? [];
  const warehouse = whs.find((w) => String(w.id) === whId) ?? whs.find((w) => w.kind === "godown") ?? whs[0] ?? null;
  const stockOf = useCallback(
    (itemId: number) => (o?.stock ?? []).filter((s) => s.itemId === itemId && (!warehouse || s.warehouseId === warehouse.id)).reduce((t, s) => t + s.qty, 0),
    [o, warehouse],
  );
  const total = useMemo(() => lines.reduce((t, l) => t + calc(l).amount, 0), [lines]);
  const items = useMemo(() => [...added.filter((a) => !o?.items.some((i) => i.id === a.id)), ...(o?.items ?? [])], [added, o]);
  if (!o) return error ? <ErrorView message={error} onRetry={reload} /> : <Loading />;

  const cols = new Map((o.columns?.length ? o.columns : DEFAULT_COLS).map((c) => [c.key, c]));
  const shows = (k: string) => cols.get(k)?.show ?? false;
  const label = (k: string, fallback: string) => cols.get(k)?.label ?? fallback;
  const inputs: { key: LineKey; label: string; decimal?: boolean; on: boolean }[] = [
    { key: "ctn", label: label("ctn", "Ctn"), on: shows("ctn") },
    { key: "pcs", label: label("pcs", "Pcs"), on: true },
    { key: "bonus", label: label("bonus", "Bonus"), on: shows("bonus") },
    { key: "rate", label: label("rate", "T.P / pc"), decimal: true, on: shows("rate") },
    { key: "disc", label: label("disc", "Disc %"), decimal: true, on: shows("disc") },
    { key: "tax", label: label("tax", "Sale Tax %"), decimal: true, on: shows("tax") },
    { key: "awh", label: label("awh", "AWH Tax %"), decimal: true, on: shows("awh") },
  ];

  const patch = (key: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const addItem = (item: Item) => {
    setPick(null);
    if (lines.some((l) => l.item.id === item.id)) return;
    setLines((ls) => [
      ...ls,
      {
        key: keySeq++,
        item,
        ctn: "",
        pcs: "",
        bonus: "",
        rate: item.rate ? String(item.rate) : "",
        disc: "",
        tax: item.taxPct ? String(item.taxPct) : "",
        awh: shop?.awhPct ? String(shop.awhPct) : "",
      },
    ]);
  };
  const pickShop = (id: number) => {
    setShopId(id);
    setPick(null);
    // AWH tax follows the shop, as on the website.
    const awh = o.shops.find((x) => x.id === id)?.awhPct;
    setLines((ls) => ls.map((l) => ({ ...l, awh: awh ? String(awh) : "" })));
  };

  const submit = async () => {
    setErr(null);
    if (!shop) return setErr("Choose a shop");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) return setErr("Date must be like 2026-12-22");
    const used = lines.filter((l) => piecesOf(l) > 0);
    if (!used.length) return setErr("Add at least one item with a qty");
    let location: unknown;
    if (manual !== null) {
      if (manual.trim().length < 3) return setErr("Type the location");
      location = { type: "manual", text: manual.trim() };
    } else {
      if (!(gps && Date.now() - gps.capturedAt < FRESH_MS)) setGpsState("reading");
      const fix = gps && Date.now() - gps.capturedAt < FRESH_MS ? gps : await readGps();
      if (!fix) return setErr("Location is needed. Turn on GPS, or tap “Type location”.");
      location = { type: "gps", ...fix };
    }
    setBusy(true);
    try {
      const res = await api<{ id: number; no: string }>("/rep/orders", {
        body: {
          customerId: shop.id,
          warehouseId: warehouse?.id ?? null,
          date: date.trim(),
          location,
          remarks: remarks.trim() || null,
          lines: used.map((l) => ({
            itemId: l.item.id,
            qty: piecesOf(l),
            tp: Number(l.rate) || 0,
            discPct: Number(l.disc) || 0,
            taxPct: Number(l.tax) || 0,
            awhPct: Number(l.awh) || 0,
            bonusQty: Number(l.bonus) || 0,
          })),
        },
      });
      Alert.alert("Order placed", `${res.no} · ${shop.name}`);
      router.replace(`/rep/order/${res.id}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not place the order");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Page
        footer={
          <>
            <Row label={`${lines.length} item${lines.length === 1 ? "" : "s"}`} value={money(total)} strong />
            <Button title="Place order" icon="send" onPress={submit} loading={busy} />
          </>
        }
      >
        <Field label="Shop *">
          <Card onPress={() => setPick("shop")} style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontWeight: "700", color: shop ? C.text : C.faint, fontSize: 16 }}>{shop?.name ?? "Choose a shop"}</Text>
              {shop && (
                <Muted>
                  Owes {money(shop.balance)}
                  {shop.creditLimit !== null ? ` · limit ${money(shop.creditLimit)}` : ""}
                </Muted>
              )}
            </View>
            <Ionicons name="chevron-forward" size={20} color={C.faint} />
          </Card>
          <Pressable onPress={() => router.push("/rep/new-shop")} hitSlop={8}>
            <Text style={{ color: C.primary, fontWeight: "600" }}>+ New shop</Text>
          </Pressable>
        </Field>

        {whs.length > 1 && (
          <Field label="Warehouse">
            <Chips options={whs.map((w) => [String(w.id), w.name] as const)} value={warehouse ? String(warehouse.id) : null} onChange={setWhId} />
          </Field>
        )}

        <Field label="Date">
          <Input value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" maxLength={10} />
        </Field>

        <Field label="Location *">
          {manual === null ? (
            <Card style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Ionicons name={gpsState === "ok" ? "location" : "location-outline"} size={22} color={gpsState === "ok" ? C.green : gpsState === "reading" ? C.faint : C.red} />
              <Text style={{ flex: 1, color: C.text }}>
                {gpsState === "reading"
                  ? "Reading GPS…"
                  : gpsState === "ok" && gps
                    ? `Current location · ±${Math.round(gps.accuracy)} m`
                    : gpsState === "denied"
                      ? "Location permission is off"
                      : "Could not read GPS"}
              </Text>
              <Pressable
                hitSlop={10}
                onPress={() => {
                  setGpsState("reading");
                  void readGps();
                }}
                accessibilityLabel="Read location again"
              >
                <Ionicons name="refresh" size={20} color={C.primary} />
              </Pressable>
            </Card>
          ) : (
            <Input value={manual} onChangeText={setManual} placeholder="Where are you? e.g. near Main Bazaar" />
          )}
          <Pressable onPress={() => setManual(manual === null ? "" : null)} hitSlop={8}>
            <Text style={{ color: C.primary, fontWeight: "600" }}>{manual === null ? "Type location" : "Use GPS"}</Text>
          </Pressable>
        </Field>

        <Title>Items</Title>
        {lines.map((l) => {
          const c = calc(l);
          const stock = stockOf(l.item.id);
          const out = outOf(l);
          const short = out > stock;
          return (
            <Card key={l.key}>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontWeight: "700", color: C.text }}>{l.item.name}</Text>
                  <Muted>stock {qty(stock, l.item.pcsPerCarton)}</Muted>
                </View>
                <Pressable hitSlop={10} onPress={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} accessibilityLabel={`Remove ${l.item.name}`}>
                  <Ionicons name="trash-outline" size={20} color={C.red} />
                </Pressable>
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {inputs
                  .filter((f) => f.on && (f.key !== "ctn" || l.item.pcsPerCarton > 1))
                  .map((f) => (
                    <View key={f.key} style={{ width: "31%", flexGrow: 1, gap: 4 }}>
                      <Muted>{f.key === "ctn" ? `${f.label} (${l.item.pcsPerCarton})` : f.label}</Muted>
                      <Input
                        value={l[f.key]}
                        onChangeText={(v) => patch(l.key, { [f.key]: f.decimal ? decimal(v) : digits(v) })}
                        keyboardType={f.decimal ? "decimal-pad" : "number-pad"}
                        placeholder="0"
                      />
                    </View>
                  ))}
              </View>
              {piecesOf(l) > 0 && (
                <View style={{ gap: 4 }}>
                  {shows("net_rate") && <Row label={label("net_rate", "Net Rate")} value={money(c.netRate)} />}
                  {shows("tax") && c.tax > 0 && <Row label={label("tax", "Sale Tax")} value={money(c.tax)} />}
                  {shows("awh") && c.awh > 0 && <Row label={label("awh", "AWH Tax")} value={money(c.awh)} />}
                  {shows("qty") && (
                    <Row
                      label={label("qty", "Total Stock")}
                      value={`${qty(out, l.item.pcsPerCarton)}${Number(l.bonus) > 0 ? ` (${Number(l.bonus)} bonus)` : ""}`}
                      tone={short ? C.red : undefined}
                    />
                  )}
                  <Row label={label("amount", "Net Amount")} value={money(c.amount)} strong />
                  {short && <Muted style={{ color: C.red }}>Invoice waits for stock</Muted>}
                </View>
              )}
            </Card>
          );
        })}
        <Button title="Add item" icon="add" variant="outline" onPress={() => setPick("item")} />

        <Field label="Remarks">
          <Input value={remarks} onChangeText={setRemarks} placeholder="Optional note" multiline />
        </Field>
        <ErrorBox message={err} />
      </Page>

      <Picker
        visible={pick === "shop"}
        title="Choose shop"
        items={o.shops}
        search={(x) => x.name}
        onClose={() => setPick(null)}
        onPick={(x) => pickShop(x.id)}
        action={{
          label: "New shop",
          onPress: () => {
            setPick(null);
            router.push("/rep/new-shop");
          },
        }}
        render={(x) => (
          <View style={{ gap: 2 }}>
            <Text style={{ fontWeight: "700", color: C.text }}>{x.name}</Text>
            <Muted>Owes {money(x.balance)}</Muted>
          </View>
        )}
      />
      <Picker
        visible={pick === "item"}
        title="Add item"
        items={items}
        search={(x) => `${x.name} ${x.code} ${x.genericName ?? ""}`}
        onClose={() => setPick(null)}
        onPick={addItem}
        action={{
          label: "New item",
          onPress: (typed) => {
            setPick(null);
            setNewItem(typed);
          },
        }}
        render={(x) => (
          <View style={{ gap: 2 }}>
            <Text style={{ fontWeight: "700", color: C.text }}>{x.name}</Text>
            <Muted>{[x.genericName, money(x.rate) + "/pc", `stock ${qty(stockOf(x.id), x.pcsPerCarton)}`].filter(Boolean).join(" · ")}</Muted>
          </View>
        )}
      />
      <NewItemSheet
        visible={newItem !== null}
        name={newItem ?? ""}
        onClose={() => setNewItem(null)}
        onSaved={(item) => {
          setNewItem(null);
          setAdded((xs) => [item, ...xs]);
          addItem(item);
        }}
      />
    </>
  );
}
