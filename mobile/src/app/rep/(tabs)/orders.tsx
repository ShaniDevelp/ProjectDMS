import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Badge, C, Card, Chips, Empty, ErrorView, Input, Loading, Muted, Page } from "@/components/ui";
import { useLoad } from "@/hooks/use-load";
import { date, money } from "@/lib/format";
import type { OrderRow } from "@/lib/types";

const FILTERS = [
  ["all", "All"],
  ["pending", "To deliver"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"],
] as const;

export default function RepOrders() {
  const { data, error, refreshing, reload } = useLoad<OrderRow[]>("/rep/orders");
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [q, setQ] = useState("");
  if (!data) return error ? <ErrorView message={error} onRetry={reload} /> : <Loading />;
  const needle = q.trim().toLowerCase();
  const rows = data.filter((o) => (filter === "all" || o.filter === filter) && (!needle || `${o.no} ${o.party}`.toLowerCase().includes(needle)));

  return (
    <View style={{ flex: 1 }}>
    <Page refreshing={refreshing} onRefresh={reload}>
      <Input value={q} onChangeText={setQ} placeholder="Search order no. or shop" clearButtonMode="while-editing" />
      <Chips options={FILTERS} value={filter} onChange={setFilter} />
      {rows.length === 0 && <Empty icon="receipt-outline" title="No orders" />}
      {rows.map((o) => (
        <Card key={o.id} onPress={() => router.push(`/rep/order/${o.id}`)}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ fontWeight: "700", color: C.text, flex: 1 }} numberOfLines={1}>
              {o.party}
            </Text>
            <Text style={{ fontWeight: "700", color: C.text }}>{money(o.total)}</Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Muted>
              {o.no} · {date(o.date)}
            </Muted>
            <Badge {...o.badge} />
          </View>
        </Card>
      ))}
      <View style={{ height: 64 }} />
    </Page>
    <Fab />
    </View>
  );
}

function Fab() {
  return (
    <Pressable
      accessibilityLabel="New order"
      onPress={() => router.push("/rep/new-order")}
      style={{ position: "absolute", right: 18, bottom: 18, width: 56, height: 56, borderRadius: 28, backgroundColor: C.primary, alignItems: "center", justifyContent: "center", elevation: 4 }}
    >
      <Ionicons name="add" size={30} color="#fff" />
    </Pressable>
  );
}
