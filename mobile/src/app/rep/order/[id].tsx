import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams } from "expo-router";
import { Linking, Pressable, Text, View } from "react-native";
import { Badge, C, Card, ErrorView, Loading, Muted, Page, Row, Title } from "@/components/ui";
import { useLoad } from "@/hooks/use-load";
import { date, money, qty } from "@/lib/format";
import type { Order } from "@/lib/types";

export default function RepOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: o, error, refreshing, reload } = useLoad<Order>(`/rep/orders/${id}`);
  if (!o) return error ? <ErrorView message={error} onRetry={reload} /> : <Loading />;

  return (
    <Page refreshing={refreshing} onRefresh={reload}>
      <Stack.Screen options={{ title: o.no }} />
      <Card>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 18, fontWeight: "800", color: C.text, flex: 1 }}>{o.customer}</Text>
          {o.phone && (
            <Pressable hitSlop={10} onPress={() => Linking.openURL(`tel:${o.phone}`)} accessibilityLabel="Call shop">
              <Ionicons name="call-outline" size={22} color={C.primary} />
            </Pressable>
          )}
        </View>
        <Muted>{date(o.date)}</Muted>
        <Badge {...o.badge} />
      </Card>

      <Card>
        <Title>Items</Title>
        {o.lines.map((l) => (
          <View key={l.id} style={{ gap: 2, paddingVertical: 6, borderTopWidth: 1, borderTopColor: C.border }}>
            <Row label={l.item} value={money(l.amount)} />
            <Muted>
              {qty(l.qty, l.ppc)} × {money(l.rate)}
              {l.invoiced > 0 ? ` · billed ${qty(l.invoiced, l.ppc)}` : ""}
            </Muted>
          </View>
        ))}
        <Row label="Total" value={money(o.total)} strong />
      </Card>

      {o.bills.length > 0 && (
        <Card>
          <Title>Bills</Title>
          {o.bills.map((b) => (
            <Row key={b.id} label={`${b.no} · ${date(b.date)}`} value={b.open > 0 ? `${money(b.open)} due` : "Paid"} tone={b.open > 0 ? C.amber : C.green} />
          ))}
        </Card>
      )}

      {o.remarks && (
        <Card>
          <Title>Remarks</Title>
          <Text style={{ color: C.text }}>{o.remarks}</Text>
        </Card>
      )}
    </Page>
  );
}
