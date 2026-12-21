import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import type { ColorValue } from "react-native";
import { SignOutButton } from "@/components/notices";
import { C, type IconName } from "@/components/ui";

function TabIcon({ name, color, size }: { name: IconName; color: ColorValue; size: number }) {
  return <Ionicons name={name} color={color as string} size={size} />;
}
const icon = (name: IconName) =>
  function Icon({ color, size }: { color: ColorValue; size: number }) {
    return <TabIcon name={name} color={color} size={size} />;
  };

export default function RepTabs() {
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: C.primary, headerTintColor: C.text, headerRight: () => <SignOutButton /> }}>
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: icon("home-outline") }} />
      <Tabs.Screen name="orders" options={{ title: "Orders", tabBarIcon: icon("receipt-outline") }} />
      <Tabs.Screen name="shops" options={{ title: "Shops", tabBarIcon: icon("storefront-outline") }} />
      <Tabs.Screen name="alerts" options={{ title: "Alerts", tabBarIcon: icon("notifications-outline") }} />
    </Tabs>
  );
}
