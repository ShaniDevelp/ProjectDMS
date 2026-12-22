import { router } from "expo-router";
import { Text, View } from "react-native";
import { RoleSwitch } from "@/components/notices";
import { Badge, Button, C, Card, ErrorView, Loading, Muted, Page, Row, Stat, Title } from "@/components/ui";
import { useLoad } from "@/hooks/use-load";
import { money, qty } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Dashboard } from "@/lib/types";

export default function RepHome() {
  const { me } = useSession();
  const { data: d, error, refreshing, reload } = useLoad<Dashboard>("/rep/dashboard");
  if (!d) return error ? <ErrorView message={error} onRetry={reload} /> : <Loading />;
  const change = d.bookedLastMtd > 0 ? Math.round(((d.bookedMonth - d.bookedLastMtd) / d.bookedLastMtd) * 100) : null;

  return (
    <Page refreshing={refreshing} onRefresh={reload}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 22, fontWeight: "800", color: C.text }}>Salam, {me?.name.split(" ")[0]}</Text>
          <Muted>{me?.business}</Muted>
        </View>
        <RoleSwitch />
      </View>
      <Button title="New order" icon="add-circle-outline" onPress={() => router.push("/rep/new-order")} />

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <Stat label={`Today · ${d.ordersToday} orders`} value={money(d.bookedToday)} />
        <Stat label={`This month · ${d.ordersMonth} orders`} value={money(d.bookedMonth)} tone={change === null ? undefined : change >= 0 ? C.green : C.red} />
        <Stat label={`To deliver · ${d.toDeliver}`} value={money(d.toDeliverAmt)} />
        <Stat label="Collected this month" value={money(d.collectedMonth)} />
      </View>

      <Card>
        <Row label="Shops ordered this month" value={`${d.shopsOrdered} of ${d.shops}`} />
        <Row label="Shops owe" value={money(d.owed)} tone={d.owed > 0 ? C.amber : undefined} />
        {change !== null && <Row label="vs last month (same days)" value={`${change >= 0 ? "+" : ""}${change}%`} tone={change >= 0 ? C.green : C.red} />}
      </Card>

      {d.overdue.length > 0 && (
        <Card>
          <Title>Overdue bills</Title>
          {d.overdue.map((o) => (
            <Row key={o.id} label={`${o.customer} · ${o.days} days`} value={money(o.open)} tone={C.red} />
          ))}
        </Card>
      )}

      {d.recent.length > 0 && (
        <Card>
          <Title>Recent orders</Title>
          {d.recent.map((o) => (
            <Card key={o.id} onPress={() => router.push(`/rep/order/${o.id}`)} style={{ padding: 10 }}>
              <Row label={`${o.no} · ${o.party}`} value={money(o.total)} />
              <Badge {...o.badge} />
            </Card>
          ))}
        </Card>
      )}

      {d.topItems.length > 0 && (
        <Card>
          <Title>Top items this month</Title>
          {d.topItems.map((t) => (
            <Row key={t.id} label={`${t.name} · ${qty(t.qty, t.ppc)}`} value={money(t.total)} />
          ))}
        </Card>
      )}
    </Page>
  );
}
