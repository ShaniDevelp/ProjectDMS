import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { Platform } from "react-native";
import { api } from "./api";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
});

/**
 * Ask for notification permission and send this phone's Expo push token to the server. Quietly does nothing
 * on a simulator, without permission, or before the app is linked to an EAS project (no projectId).
 */
export async function registerPush() {
  try {
    if (!Device.isDevice) return;
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", { name: "Orders & deliveries", importance: AndroidImportance.HIGH });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== "granted") return;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return;
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api("/push-token", { body: { token: data } });
  } catch (e) {
    console.warn("push registration failed", e);
  }
}

/** Stop notifications to this phone (before signing out). */
export async function unregisterPush() {
  await api("/push-token", { body: { token: null } }).catch(() => undefined);
}

/** Where a notification should open in the app (the server sends web paths). */
export function appPathFor(href: unknown): string | null {
  if (typeof href !== "string") return null;
  const order = href.match(/^\/rep\/orders\/(\d+)/);
  if (order) return `/rep/order/${order[1]}`;
  if (href.startsWith("/rep")) return "/rep";
  if (href.startsWith("/delivery")) return "/driver";
  return null;
}
