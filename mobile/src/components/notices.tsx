import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";
import { useLoad } from "@/hooks/use-load";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { appPathFor } from "@/lib/push";
import { useSession } from "@/lib/session";
import type { Notice, Role } from "@/lib/types";
import { C, Card, Empty, ErrorView, Loading, Muted, Page } from "./ui";

/** My notifications, newest first. Opening the list marks them read. */
export function Notices() {
  const { data, error, refreshing, reload } = useLoad<{ items: Notice[]; unread: number }>("/notifications");
  const unread = data?.unread ?? 0;
  useEffect(() => {
    if (unread > 0) void api("/notifications", { body: {} }).catch(() => undefined);
  }, [unread]);

  if (!data) return error ? <ErrorView message={error} onRetry={reload} /> : <Loading />;
  return (
    <Page refreshing={refreshing} onRefresh={reload}>
      {data.items.length === 0 && <Empty icon="notifications-off-outline" title="No notifications" />}
      {data.items.map((n) => {
        const to = appPathFor(n.href);
        return (
          <Card key={n.id} onPress={to ? () => router.push(to as never) : undefined} style={!n.read && { borderColor: C.primary }}>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Ionicons name={n.read ? "notifications-outline" : "notifications"} size={20} color={n.read ? C.faint : C.primary} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontWeight: "700", color: C.text }}>{n.title}</Text>
                {n.body && <Text style={{ color: C.text }}>{n.body}</Text>}
                <Muted>{dateTime(n.at)}</Muted>
              </View>
            </View>
          </Card>
        );
      })}
    </Page>
  );
}

/** Header button: sign out (asks first). */
export function SignOutButton() {
  const { signOut, me } = useSession();
  return (
    <Pressable
      hitSlop={12}
      style={{ paddingHorizontal: 12 }}
      accessibilityLabel="Sign out"
      onPress={() =>
        Alert.alert("Sign out?", me ? `${me.name} · ${me.business}` : undefined, [
          { text: "Cancel", style: "cancel" },
          { text: "Sign out", style: "destructive", onPress: () => void signOut() },
        ])
      }
    >
      <Ionicons name="log-out-outline" size={24} color={C.text} />
    </Pressable>
  );
}

const ROLE_NAME: Record<Role, string> = { salesperson: "Salesperson", delivery: "Delivery" };

/** For a login with both app roles: one tap moves to the other role's screens. */
export function RoleSwitch() {
  const { me, switchRole } = useSession();
  const [busy, setBusy] = useState(false);
  const other = (["salesperson", "delivery"] as Role[]).find((r) => r !== me?.role && me?.roles.includes(r));
  if (!me || !other) return null;
  const go = async () => {
    setBusy(true);
    const err = await switchRole(other);
    setBusy(false);
    if (err) Alert.alert("Could not switch", err);
    else router.replace("/");
  };
  return (
    <Pressable
      onPress={go}
      disabled={busy}
      accessibilityLabel={`Switch to ${ROLE_NAME[other]}`}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 12,
        height: 36,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: C.border,
        backgroundColor: pressed ? C.bg : C.card,
        opacity: busy ? 0.6 : 1,
      })}
    >
      {busy ? <ActivityIndicator size="small" color={C.primary} /> : <Ionicons name="swap-horizontal" size={18} color={C.primary} />}
      <Text style={{ fontWeight: "700", color: C.text }}>{ROLE_NAME[other]}</Text>
    </Pressable>
  );
}
