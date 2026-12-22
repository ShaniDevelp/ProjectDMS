import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Linking, Pressable, Text, View } from "react-native";
import { RoleSwitch } from "@/components/notices";
import { Badge, Button, C, Card, Empty, ErrorView, Loading, Muted, Page, Stat, Title } from "@/components/ui";
import { useLoad } from "@/hooks/use-load";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Stop, Stops, Tone } from "@/lib/types";

const STATUS: Record<Stop["status"], { label: string; tone: Tone }> = {
  assigned: { label: "To start", tone: "gray" },
  out: { label: "On the way", tone: "blue" },
  delivered: { label: "Delivered", tone: "green" },
  partial: { label: "Part delivered", tone: "amber" },
  failed: { label: "Not delivered", tone: "red" },
  cancelled: { label: "Cancelled", tone: "gray" },
};

export default function DriverHome() {
  const { me } = useSession();
  const { data, error, refreshing, reload } = useLoad<Stops>("/delivery/stops");
  const [busy, setBusy] = useState(false);
  if (!data) return error ? <ErrorView message={error} onRetry={reload} /> : <Loading />;
  const toStart = data.open.filter((x) => x.status === "assigned").length;

  const startAll = async () => {
    setBusy(true);
    try {
      await api("/delivery/start", { body: {} });
      await reload();
    } catch (e) {
      Alert.alert("Could not start", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page refreshing={refreshing} onRefresh={reload}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 22, fontWeight: "800", color: C.text }}>Salam, {me?.name.split(" ")[0]}</Text>
          <Muted>{me?.business}</Muted>
        </View>
        <RoleSwitch />
      </View>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Stat label={`To collect · ${data.open.length} stops`} value={money(data.toCollect)} />
        <Stat label="Collected today" value={money(data.collectedToday)} tone={C.green} />
      </View>
      {toStart > 0 && <Button title={`Start route (${toStart} stop${toStart === 1 ? "" : "s"})`} icon="navigate" onPress={startAll} loading={busy} />}

      <Title>Open stops</Title>
      {data.open.length === 0 && <Empty icon="checkmark-done-outline" title="No stops right now" />}
      {data.open.map((x) => (
        <StopCard key={x.id} stop={x} />
      ))}

      {data.done.length > 0 && (
        <>
          <Title>Done today</Title>
          {data.done.map((x) => (
            <StopCard key={x.id} stop={x} />
          ))}
        </>
      )}
    </Page>
  );
}

function StopCard({ stop: x }: { stop: Stop }) {
  const open = x.status === "assigned" || x.status === "out";
  const st = STATUS[x.status];
  const where = [x.address, x.territory].filter(Boolean).join(", ");
  return (
    <Card onPress={open ? () => router.push(`/driver/stop/${x.id}`) : undefined} style={!open && { opacity: 0.75 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ fontWeight: "700", color: C.text, flex: 1, fontSize: 16 }}>{x.customer}</Text>
        <Text style={{ fontWeight: "700", color: C.text }}>{money(open ? x.amount : x.collected)}</Text>
      </View>
      {where ? <Muted>{where}</Muted> : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Badge {...st} />
        <Muted>
          {x.invoiceNo ?? x.soNo} · {x.items} item{x.items === 1 ? "" : "s"}
        </Muted>
      </View>
      {open && (
        <View style={{ flexDirection: "row", gap: 10 }}>
          {x.phone && <Action icon="call-outline" label="Call" onPress={() => Linking.openURL(`tel:${x.phone}`)} />}
          {where ? <Action icon="map-outline" label="Map" onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${x.customer}, ${where}`)}`)} /> : null}
        </View>
      )}
    </Card>
  );
}

function Action({ icon, label, onPress }: { icon: "call-outline" | "map-outline"; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flexDirection: "row", gap: 6, alignItems: "center", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.primarySoft }}>
      <Ionicons name={icon} size={18} color={C.primary} />
      <Text style={{ color: C.primary, fontWeight: "700" }}>{label}</Text>
    </Pressable>
  );
}
