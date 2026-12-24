import * as Notifications from "expo-notifications";
import { router, SplashScreen, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { AppUpdate } from "@/components/app-update";
import { C } from "@/components/ui";
import { appPathFor } from "@/lib/push";
import { SessionProvider, useSession } from "@/lib/session";

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <SessionProvider>
      <StatusBar style="dark" />
      <Root />
    </SessionProvider>
  );
}

function Root() {
  const { me, isLoading } = useSession();

  useEffect(() => {
    if (!isLoading) SplashScreen.hide();
  }, [isLoading]);

  // Tapping a notification opens the matching screen.
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!me || !last || last.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const to = appPathFor(last.notification.request.content.data?.href);
    if (to && to.startsWith(me.role === "delivery" ? "/driver" : "/rep")) router.push(to as never);
  }, [last, me]);

  if (isLoading) return null;
  return (
    <>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
        <Stack.Protected guard={!me}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={me?.role === "salesperson"}>
          <Stack.Screen name="rep" />
        </Stack.Protected>
        <Stack.Protected guard={me?.role === "delivery"}>
          <Stack.Screen name="driver" />
        </Stack.Protected>
        <Stack.Screen name="index" />
      </Stack>
      <AppUpdate />
    </>
  );
}
