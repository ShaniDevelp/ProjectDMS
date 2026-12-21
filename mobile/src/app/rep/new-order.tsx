import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, Text, View } from "react-native";
import { Picker } from "@/components/picker";
import { Button, C, Card, ErrorBox, ErrorView, Field, Input, Loading, Muted, Page, Row, Title } from "@/components/ui";
import { useLoad } from "@/hooks/use-load";
import { api } from "@/lib/api";
import { money, qty } from "@/lib/format";
import type { OrderOptions } from "@/lib/types";

type Item = OrderOptions["items"][number];
type Line = { key: number; item: Item; ctn: string; pcs: string; disc: string };
type Gps = { lat: number; lng: number; accuracy: number; capturedAt: number };

let keySeq = 1;
const digits = (v: string) => v.replace(/\D/g, "");
const piecesOf = (l: Line) => (Number(l.ctn) || 0) * l.item.pcsPerCarton + (Number(l.pcs) || 0);
const amountOf = (l: Line) => piecesOf(l) * l.item.rate * (1 - Math.min(100, Number(l.disc) || 0) / 100) * (1 + l.item.taxPct / 100);
/** Readings older than this are taken again before sending (the server refuses ones over 2 minutes). */
const FRESH_MS = 90_000;

export default function NewOrder() {
  const params = useLocalSearchParams<{ shop?: string }>();
  const { data: o, error, reload } = useLoad<OrderOptions>("/rep/options");
  const [shopId, setShopId] = useState<number | null>(params.shop ? Number(params.shop) : null);
  const [lines, setLines] = useState<Line[]>([]);
  const [remarks, setRemarks] = useState("");
  const [pick, setPick] = useState<"shop" | "item" | null>(null);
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
  const total = useMemo(() => lines.reduce((t, l) => t + amountOf(l), 0), [lines]);
  if (!o) return error ? <ErrorView message={error} onRetry={reload} /> : <Loading />;

  const patch = (key: number, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const addItem = (item: Item) => {
    setPick(null);
    const have = lines.find((l) => l.item.id === item.id);
    if (have) return;
    setLines((ls) => [...ls, { key: keySeq++, item, ctn: "", pcs: "", disc: "" }]);
  };

  const submit = async () => {
    setErr(null);
    if (!shop) return setErr("Choose a shop");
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
          location,
          remarks: remarks.trim() || null,
          lines: used.map((l) => ({ itemId: l.item.id, qty: piecesOf(l), ...(Number(l.disc) > 0 ? { discPct: Number(l.disc) } : {}) })),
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
              <Pressable hitSlop={10} onPress={() => {
                  setGpsState("reading");
                  void readGps();
                }}
                accessibilityLabel="Read location again">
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
        {lines.map((l) => (
          <Card key={l.key}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontWeight: "700", color: C.text }}>{l.item.name}</Text>
                <Muted>
                  {money(l.item.rate)}/pc · stock {qty(l.item.stock, l.item.pcsPerCarton)}
                </Muted>
              </View>
              <Pressable hitSlop={10} onPress={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} accessibilityLabel={`Remove ${l.item.name}`}>
                <Ionicons name="trash-outline" size={20} color={C.red} />
              </Pressable>
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {l.item.pcsPerCarton > 1 && (
                <View style={{ flex: 1, gap: 4 }}>
                  <Muted>Ctn ({l.item.pcsPerCarton})</Muted>
                  <Input value={l.ctn} onChangeText={(v) => patch(l.key, { ctn: digits(v) })} keyboardType="number-pad" placeholder="0" />
                </View>
              )}
              <View style={{ flex: 1, gap: 4 }}>
                <Muted>Pcs</Muted>
                <Input value={l.pcs} onChangeText={(v) => patch(l.key, { pcs: digits(v) })} keyboardType="number-pad" placeholder="0" />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Muted>Disc %</Muted>
                <Input value={l.disc} onChangeText={(v) => patch(l.key, { disc: v.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" placeholder="0" />
              </View>
            </View>
            {piecesOf(l) > 0 && (
              <Row label={qty(piecesOf(l), l.item.pcsPerCarton)} value={money(amountOf(l))} tone={piecesOf(l) > l.item.stock ? C.amber : undefined} />
            )}
          </Card>
        ))}
        <Button title="Add item" icon="add" variant="outline" onPress={() => setPick("item")} />

        <Field label="Remarks">
          <Input value={remarks} onChangeText={setRemarks} placeholder="Optional" multiline />
        </Field>
        <ErrorBox message={err} />
      </Page>

      <Picker
        visible={pick === "shop"}
        title="Choose shop"
        items={o.shops}
        search={(x) => x.name}
        onClose={() => setPick(null)}
        onPick={(x) => {
          setShopId(x.id);
          setPick(null);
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
        items={o.items}
        search={(x) => `${x.name} ${x.code} ${x.genericName ?? ""}`}
        onClose={() => setPick(null)}
        onPick={addItem}
        render={(x) => (
          <View style={{ gap: 2 }}>
            <Text style={{ fontWeight: "700", color: C.text }}>{x.name}</Text>
            <Muted>
              {[x.genericName, money(x.rate) + "/pc", `stock ${qty(x.stock, x.pcsPerCarton)}`].filter(Boolean).join(" · ")}
            </Muted>
          </View>
        )}
      />
    </>
  );
}
