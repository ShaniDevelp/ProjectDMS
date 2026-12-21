import { Stack } from "expo-router";
import { C } from "@/components/ui";

export default function RepLayout() {
  return (
    <Stack screenOptions={{ headerTintColor: C.text, contentStyle: { backgroundColor: C.bg } }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="order/[id]" options={{ title: "Order" }} />
      <Stack.Screen name="new-order" options={{ title: "New order" }} />
      <Stack.Screen name="new-shop" options={{ title: "New shop" }} />
    </Stack>
  );
}
