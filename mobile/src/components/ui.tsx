import { Ionicons } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import type { Tone } from "@/lib/types";

export const C = {
  primary: "#7c3aed",
  primarySoft: "#f3e8ff",
  bg: "#f6f7fb",
  card: "#ffffff",
  text: "#0f172a",
  muted: "#64748b",
  faint: "#94a3b8",
  border: "#e2e8f0",
  green: "#047857",
  red: "#b91c1c",
  amber: "#b45309",
};

const TONES: Record<Tone, { bg: string; fg: string }> = {
  gray: { bg: "#f1f5f9", fg: "#334155" },
  blue: { bg: "#e0f2fe", fg: "#0369a1" },
  amber: { bg: "#fef3c7", fg: "#92400e" },
  green: { bg: "#d1fae5", fg: "#047857" },
  red: { bg: "#fee2e2", fg: "#b91c1c" },
};

export type IconName = ComponentProps<typeof Ionicons>["name"];

/**
 * Lifts a screen above the keyboard. Android draws edge-to-edge, so the window no longer resizes by itself:
 * it needs "padding" there too, or the keyboard covers the fields.
 */
export const KEYBOARD_BEHAVIOR = "padding" as const;

/** Scrolling page with pull-to-refresh. */
export function Page({ children, refreshing, onRefresh, footer }: { children: ReactNode; refreshing?: boolean; onRefresh?: () => void; footer?: ReactNode }) {
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={KEYBOARD_BEHAVIOR}>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: footer ? 24 : 40 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.primary} /> : undefined}
      >
        {children}
      </ScrollView>
      {footer && <View style={s.footer}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  if (onPress)
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [s.card, style, pressed && { opacity: 0.7 }]}>
        {children}
      </Pressable>
    );
  return <View style={[s.card, style]}>{children}</View>;
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={s.title}>{children}</Text>;
}

export function Muted({ children, style }: { children: ReactNode; style?: object }) {
  return <Text style={[s.muted, style]}>{children}</Text>;
}

/** Label on the left, value on the right. */
export function Row({ label, value, strong, tone }: { label: string; value: ReactNode; strong?: boolean; tone?: string }) {
  return (
    <View style={s.row}>
      <Text style={s.muted}>{label}</Text>
      <Text style={[s.value, strong && { fontWeight: "700", fontSize: 16 }, tone ? { color: tone } : null]}>{value}</Text>
    </View>
  );
}

export function Badge({ label, tone }: { label: string; tone: Tone }) {
  const t = TONES[tone] ?? TONES.gray;
  return (
    <View style={[s.badge, { backgroundColor: t.bg }]}>
      <Text style={{ color: t.fg, fontSize: 12, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}

/** A number tile for dashboards. */
export function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <View style={[s.card, { flex: 1, minWidth: 140, gap: 4 }]}>
      <Text style={s.muted}>{label}</Text>
      <Text style={{ fontSize: 20, fontWeight: "700", color: tone ?? C.text }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

export function Button({
  title,
  onPress,
  icon,
  variant = "primary",
  loading,
  disabled,
}: {
  title: string;
  onPress: () => void;
  icon?: IconName;
  variant?: "primary" | "outline" | "danger";
  loading?: boolean;
  disabled?: boolean;
}) {
  const off = disabled || loading;
  const fg = variant === "primary" ? "#fff" : variant === "danger" ? C.red : C.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [s.btn, variant === "primary" ? { backgroundColor: C.primary } : s.btnOutline, variant === "danger" && { borderColor: "#fecaca" }, (pressed || off) && { opacity: 0.6 }]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: "700", fontSize: 15 }}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      {children}
    </View>
  );
}

export function Input(props: TextInputProps & { invalid?: boolean }) {
  const { invalid, style, ...rest } = props;
  return <TextInput placeholderTextColor={C.faint} {...rest} style={[s.input, invalid && { borderColor: C.red, backgroundColor: "#fef2f2" }, style]} />;
}

/** One-of-several choice as pills. */
export function Chips<T extends string>({ options, value, onChange }: { options: readonly (readonly [T, string])[]; value: T | null; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {options.map(([k, label]) => {
        const on = value === k;
        return (
          <Pressable key={k} onPress={() => onChange(k)} style={[s.chip, on && { backgroundColor: C.primary, borderColor: C.primary }]}>
            <Text style={{ color: on ? "#fff" : C.text, fontWeight: "600" }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Loading() {
  return (
    <View style={s.center}>
      <ActivityIndicator size="large" color={C.primary} />
    </View>
  );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={[s.center, { gap: 12, padding: 24 }]}>
      <Ionicons name="cloud-offline-outline" size={40} color={C.faint} />
      <Text style={[s.muted, { textAlign: "center" }]}>{message}</Text>
      {onRetry && <Button title="Try again" variant="outline" icon="refresh" onPress={onRetry} />}
    </View>
  );
}

export function Empty({ icon, title }: { icon: IconName; title: string }) {
  return (
    <View style={[s.center, { gap: 10, paddingVertical: 48 }]}>
      <Ionicons name={icon} size={40} color={C.faint} />
      <Text style={[s.muted, { fontSize: 15 }]}>{title}</Text>
    </View>
  );
}

export function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <View style={s.errorBox}>
      <Ionicons name="alert-circle" size={18} color={C.red} />
      <Text style={{ color: C.red, flex: 1 }}>{message}</Text>
    </View>
  );
}

export const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: C.border, gap: 8 },
  title: { fontSize: 16, fontWeight: "700", color: C.text },
  muted: { color: C.muted, fontSize: 13 },
  label: { color: C.text, fontSize: 13, fontWeight: "600" },
  value: { color: C.text, fontSize: 14, fontWeight: "600" },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  badge: { alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  btn: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", minHeight: 50, borderRadius: 12, paddingHorizontal: 18 },
  btnOutline: { borderWidth: 1.5, borderColor: C.primary, backgroundColor: "#fff" },
  input: { borderWidth: 1, borderColor: C.border, backgroundColor: "#fff", borderRadius: 10, paddingHorizontal: 12, minHeight: 48, fontSize: 16, color: C.text },
  chip: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: C.border, backgroundColor: "#fff" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: C.bg },
  errorBox: { flexDirection: "row", gap: 8, alignItems: "flex-start", backgroundColor: "#fef2f2", borderColor: "#fecaca", borderWidth: 1, borderRadius: 10, padding: 12 },
  footer: { padding: 12, paddingBottom: 20, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.border, gap: 8 },
});
