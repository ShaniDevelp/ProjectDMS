import { Ionicons } from "@expo/vector-icons";
import * as Application from "expo-application";
import * as Updates from "expo-updates";
import { useEffect, useState } from "react";
import { AppState, Linking, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import { Button, C } from "./ui";

type Release = { latest: string; url: string | null; update: boolean; required: boolean };

/**
 * Keeps the app current. A JS update (EAS Update) downloads quietly and offers a restart; a new APK is
 * offered from the server's release info, and an app older than the minimum version is blocked until updated.
 */
export function AppUpdate() {
  const insets = useSafeAreaInsets();
  const [release, setRelease] = useState<Release | null>(null);
  const [hidden, setHidden] = useState(false);
  const { isUpdatePending } = Updates.useUpdates();

  useEffect(() => {
    const check = () => {
      const v = Application.nativeApplicationVersion;
      if (v) void api<Release>(`/app-version?v=${encodeURIComponent(v)}`).then(setRelease, () => undefined);
      if (Updates.isEnabled && !__DEV__) {
        void Updates.checkForUpdateAsync()
          .then((r) => (r.isAvailable ? Updates.fetchUpdateAsync() : null))
          .catch(() => undefined);
      }
    };
    check();
    const sub = AppState.addEventListener("change", (s) => s === "active" && check());
    return () => sub.remove();
  }, []);

  const open = () => release?.url && void Linking.openURL(release.url);

  if (release?.required && release.url) {
    return (
      <View style={{ position: "absolute", inset: 0, backgroundColor: C.bg, alignItems: "center", justifyContent: "center", padding: 32, gap: 16 }}>
        <View style={{ width: 72, height: 72, borderRadius: 20, backgroundColor: C.primarySoft, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="cloud-download-outline" size={36} color={C.primary} />
        </View>
        <Text style={{ fontSize: 20, fontWeight: "800", color: C.text }}>Update required</Text>
        <Text style={{ color: C.muted }}>v{release.latest}</Text>
        <View style={{ alignSelf: "stretch" }}>
          <Button title="Update" icon="download-outline" onPress={open} />
        </View>
      </View>
    );
  }

  const apk = release?.update && release.url;
  if (hidden || (!apk && !isUpdatePending)) return null;
  return (
    <View
      style={{
        position: "absolute",
        left: 12,
        right: 12,
        bottom: insets.bottom + 12,
        backgroundColor: C.text,
        borderRadius: 14,
        paddingVertical: 10,
        paddingLeft: 14,
        paddingRight: 6,
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        elevation: 6,
      }}
    >
      <Ionicons name={apk ? "cloud-download-outline" : "refresh"} size={20} color="#fff" />
      <Text style={{ flex: 1, color: "#fff", fontWeight: "600" }}>{apk ? `New version ${release!.latest}` : "Update ready"}</Text>
      <Pressable onPress={apk ? open : () => void Updates.reloadAsync()} hitSlop={8} style={{ paddingHorizontal: 10, paddingVertical: 6 }}>
        <Text style={{ color: "#c4b5fd", fontWeight: "800" }}>{apk ? "Update" : "Restart"}</Text>
      </Pressable>
      <Pressable onPress={() => setHidden(true)} hitSlop={8} accessibilityLabel="Close" style={{ padding: 6 }}>
        <Ionicons name="close" size={18} color="#94a3b8" />
      </Pressable>
    </View>
  );
}
