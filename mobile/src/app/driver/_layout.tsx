import { Ionicons } from "@expo/vector-icons";
import { router, Stack } from "expo-router";
import { Pressable, View } from "react-native";
import { SignOutButton } from "@/components/notices";
import { C } from "@/components/ui";

export default function DriverLayout() {
  return (
    <Stack screenOptions={{ headerTintColor: C.text, contentStyle: { backgroundColor: C.bg } }}>
      <Stack.Screen
        name="index"
        options={{
          title: "My deliveries",
          headerRight: () => (
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Pressable hitSlop={12} style={{ paddingHorizontal: 8 }} onPress={() => router.push("/driver/alerts")} accessibilityLabel="Notifications">
                <Ionicons name="notifications-outline" size={23} color={C.text} />
              </Pressable>
              <SignOutButton />
            </View>
          ),
        }}
      />
      <Stack.Screen name="stop/[id]" options={{ title: "Delivery" }} />
      <Stack.Screen name="alerts" options={{ title: "Notifications" }} />
    </Stack>
  );
}
