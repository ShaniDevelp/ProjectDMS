import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { Badge, Button, C, Card, Empty, ErrorView, Input, Loading, Muted, Page, Row } from "@/components/ui";
import { useLoad } from "@/hooks/use-load";
import { date, money } from "@/lib/format";
import type { Area, Shop } from "@/lib/types";

export default function RepShops() {
  const { data, error, refreshing, reload } = useLoad<{ shops: Shop[]; areas: Area[] }>("/rep/shops");
  const [q, setQ] = useState("");
  if (!data) return error ? <ErrorView message={error} onRetry={reload} /> : <Loading />;
  const needle = q.trim().toLowerCase();
  const shops = data.shops.filter((x) => !needle || `${x.name} ${x.address ?? ""} ${x.territory ?? ""}`.toLowerCase().includes(needle));

  return (
    <Page refreshing={refreshing} onRefresh={reload}>
      <Input value={q} onChangeText={setQ} placeholder="Search shop, area or address" clearButtonMode="while-editing" />
      <Button title="Add shop" icon="add-outline" variant="outline" onPress={() => router.push("/rep/new-shop")} />
      {shops.length === 0 && <Empty icon="storefront-outline" title="No shops" />}
      {shops.map((x) => (
        <Card key={x.id}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontWeight: "700", color: C.text, flex: 1 }}>{x.name}</Text>
            {x.blocked && <Badge label="Blocked" tone="red" />}
            {x.overdue > 0 && <Badge label="Overdue" tone="amber" />}
          </View>
          {(x.territory || x.address) && <Muted>{[x.territory, x.address].filter(Boolean).join(" · ")}</Muted>}
          <Row label="Owes" value={money(x.balance)} tone={x.overdue > 0 ? C.red : undefined} />
          <Row label="This month" value={money(x.monthBooked)} />
          <Row label="Last order" value={date(x.lastOrder)} />
          <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
            {!x.blocked && (
              <Pressable onPress={() => router.push({ pathname: "/rep/new-order", params: { shop: String(x.id) } })} style={pill}>
                <Ionicons name="add-circle-outline" size={18} color={C.primary} />
                <Text style={{ color: C.primary, fontWeight: "700" }}>Order</Text>
              </Pressable>
            )}
            {x.phone && (
              <Pressable onPress={() => Linking.openURL(`tel:${x.phone}`)} style={pill}>
                <Ionicons name="call-outline" size={18} color={C.primary} />
                <Text style={{ color: C.primary, fontWeight: "700" }}>Call</Text>
              </Pressable>
            )}
          </View>
        </Card>
      ))}
    </Page>
  );
}

const pill = { flexDirection: "row", gap: 6, alignItems: "center", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.primarySoft } as const;
