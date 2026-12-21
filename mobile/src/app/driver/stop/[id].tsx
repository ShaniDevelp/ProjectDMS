import { Ionicons } from "@expo/vector-icons";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Linking, Pressable, Text, View } from "react-native";
import { Button, C, Card, Chips, ErrorBox, ErrorView, Field, Input, Loading, Muted, Page, Row, Title } from "@/components/ui";
import { useLoad } from "@/hooks/use-load";
import { api } from "@/lib/api";
import { money, qty } from "@/lib/format";
import type { StopDetail } from "@/lib/types";

const DELIVERY = [
  ["all", "All delivered"],
  ["returns", "Some returned"],
  ["none", "Not delivered"],
] as const;
const PAY = [
  ["full", "Paid in full"],
  ["credit", "Credit"],
  ["part", "Part paid"],
] as const;
const METHOD = [
  ["cash", "Cash"],
  ["bank", "Bank"],
  ["cheque", "Cheque"],
] as const;
const REASONS = [
  ["refused", "Shop refused it"],
  ["damaged", "Damaged"],
  ["closed", "Shop was closed"],
  ["wrong", "Wrong or extra item"],
  ["other", "Other"],
] as const;
type Reason = (typeof REASONS)[number][0];

const digits = (v: string) => v.replace(/\D/g, "");

export default function StopScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: d, error, reload } = useLoad<StopDetail>(`/delivery/stops/${id}`);
  if (!d) return error ? <ErrorView message={error} onRetry={reload} /> : <Loading />;
  return <CompleteForm d={d} />;
}

function CompleteForm({ d }: { d: StopDetail }) {
  const [dmode, setDmode] = useState<(typeof DELIVERY)[number][0]>("all");
  const [rets, setRets] = useState(() => d.lines.map(() => ({ ctn: "", pcs: "" })));
  const [reasons, setReasons] = useState<(Reason | null)[]>(() => d.lines.map(() => null));
  const [pay, setPay] = useState<(typeof PAY)[number][0]>("full");
  const [part, setPart] = useState("");
  const [method, setMethod] = useState<(typeof METHOD)[number][0]>("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const returned = (i: number) => (Number(rets[i].ctn) || 0) * d.lines[i].ppc + (Number(rets[i].pcs) || 0);
  const qtyOf = (i: number) => (dmode === "all" ? d.lines[i].planned : dmode === "none" ? 0 : Math.max(0, d.lines[i].planned - returned(i)));
  const short = d.lines.map((l, i) => qtyOf(i) < l.planned);
  const anything = d.lines.some((_, i) => qtyOf(i) > 0);
  const delivered = d.lines.reduce((t, l, i) => t + qtyOf(i) * l.rate, 0);
  const planned = d.lines.reduce((t, l) => t + l.planned * l.rate, 0);
  const isInvoice = d.kind === "invoice";
  // Order stops: the bill is what is delivered. Invoice stops: returns reduce what the shop owes.
  const total = isInvoice ? Math.max(0, (d.balance ?? 0) - (planned - delivered)) : delivered;
  const settled = isInvoice && (d.balance ?? 0) <= 0;
  const paid = !anything || settled ? 0 : pay === "full" ? total : pay === "part" ? Math.min(Number(part) || 0, total) : 0;
  const where = [d.address, d.territory].filter(Boolean).join(", ");

  const submit = () => {
    setErr(null);
    const over = d.lines.findIndex((l, i) => dmode === "returns" && returned(i) > l.planned);
    if (over >= 0) return setErr(`${d.lines[over].item}: you can't return more than was sent`);
    if (dmode === "returns" && !short.some(Boolean)) return setErr("Enter what was returned, or choose “All delivered”");
    const noReason = d.lines.findIndex((_, i) => short[i] && !reasons[i]);
    if (noReason >= 0) return setErr(`Say why ${d.lines[noReason].item} was not fully delivered`);
    if (anything && !settled && pay === "part" && !(Number(part) > 0)) return setErr("Enter the amount you received");
    Alert.alert(anything ? "Complete delivery?" : "Mark as not delivered?", `${d.customer}${paid > 0 ? ` · received ${money(paid)}` : ""}`, [
      { text: "Cancel", style: "cancel" },
      { text: "Confirm", onPress: () => void send() },
    ]);
  };

  const send = async () => {
    setBusy(true);
    try {
      await api(`/delivery/stops/${d.id}/complete`, {
        body: {
          lines: d.lines.map((l, i) => ({ lineId: l.id, qty: qtyOf(i), reason: short[i] ? reasons[i] : null })),
          paid,
          method,
          reference: reference.trim() || null,
          note: note.trim() || null,
        },
      });
      router.back();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page footer={<Button title={anything ? "Complete delivery" : "Mark not delivered"} icon="checkmark-circle" onPress={submit} loading={busy} variant={anything ? "primary" : "danger"} />}>
      <Stack.Screen options={{ title: d.invoiceNo ?? d.soNo ?? "Delivery" }} />
      <Card>
        <Text style={{ fontSize: 18, fontWeight: "800", color: C.text }}>{d.customer}</Text>
        {d.owner && <Muted>{d.owner}</Muted>}
        {where ? <Muted>{where}</Muted> : null}
        <Muted>From {d.warehouse}</Muted>
        <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
          {d.phone && <Pill icon="call-outline" label="Call" onPress={() => Linking.openURL(`tel:${d.phone}`)} />}
          {where ? <Pill icon="map-outline" label="Map" onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${d.customer}, ${where}`)}`)} /> : null}
        </View>
        {d.remarks && <Text style={{ color: C.text }}>{d.remarks}</Text>}
      </Card>

      <Field label="What happened?">
        <Chips
          options={DELIVERY}
          value={dmode}
          onChange={(m) => {
            setDmode(m);
            setReasons(d.lines.map(() => null));
            setErr(null);
          }}
        />
      </Field>

      <Title>Items</Title>
      {d.lines.map((l, i) => (
        <Card key={l.id}>
          <Row label={l.item} value={money(qtyOf(i) * l.rate)} />
          <Muted>
            Sent {qty(l.planned, l.ppc)} · delivered {qty(qtyOf(i), l.ppc)}
          </Muted>
          {dmode === "returns" && (
            <View style={{ flexDirection: "row", gap: 8 }}>
              {l.ppc > 1 && (
                <View style={{ flex: 1, gap: 4 }}>
                  <Muted>Returned ctn</Muted>
                  <Input value={rets[i].ctn} keyboardType="number-pad" placeholder="0" onChangeText={(v) => setRets((r) => r.map((x, k) => (k === i ? { ...x, ctn: digits(v) } : x)))} />
                </View>
              )}
              <View style={{ flex: 1, gap: 4 }}>
                <Muted>Returned pcs</Muted>
                <Input value={rets[i].pcs} keyboardType="number-pad" placeholder="0" onChangeText={(v) => setRets((r) => r.map((x, k) => (k === i ? { ...x, pcs: digits(v) } : x)))} />
              </View>
            </View>
          )}
          {short[i] && (
            <Field label="Why?">
              <Chips options={REASONS} value={reasons[i]} onChange={(v) => setReasons((r) => r.map((x, k) => (k === i ? v : x)))} />
            </Field>
          )}
        </Card>
      ))}

      {anything && !settled && (
        <Card>
          <Title>Payment</Title>
          <Chips options={PAY} value={pay} onChange={setPay} />
          {pay === "part" && <Input value={part} onChangeText={(v) => setPart(v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="Amount received" />}
          {pay !== "credit" && (
            <>
              <Chips options={METHOD} value={method} onChange={setMethod} />
              {method !== "cash" && <Input value={reference} onChangeText={setReference} placeholder={method === "cheque" ? "Cheque no." : "Transaction ID"} />}
            </>
          )}
        </Card>
      )}

      <Card>
        <Row label="Bill" value={money(total)} />
        <Row label="Received" value={money(paid)} tone={C.green} />
        <Row label="Still due" value={money(Math.max(0, total - paid))} tone={total - paid > 0 ? C.amber : undefined} strong />
      </Card>

      <Field label="Note">
        <Input value={note} onChangeText={setNote} placeholder="Optional" multiline />
      </Field>
      <ErrorBox message={err} />
    </Page>
  );
}

function Pill({ icon, label, onPress }: { icon: "call-outline" | "map-outline"; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flexDirection: "row", gap: 6, alignItems: "center", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.primarySoft }}>
      <Ionicons name={icon} size={18} color={C.primary} />
      <Text style={{ color: C.primary, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
}
