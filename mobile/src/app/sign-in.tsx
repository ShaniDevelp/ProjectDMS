import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, C, Chips, ErrorBox, Field, Input } from "@/components/ui";
import { useSession } from "@/lib/session";
import type { Role } from "@/lib/types";

const ROLE_LABEL: Record<Role, string> = { salesperson: "Salesperson", delivery: "Delivery" };

export default function SignIn() {
  const { signIn } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [choose, setChoose] = useState<Role[] | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!email.trim() || !password) return setError("Enter your email or phone and password");
    if (choose && !role) return setError("Choose how to sign in");
    setBusy(true);
    setError(null);
    const res = await signIn(email, password, role ?? undefined);
    setBusy(false);
    if (res.ok) return router.replace("/");
    if ("choose" in res) return setChoose(res.choose);
    setError(res.error);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24, gap: 18 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: "center", gap: 6, marginBottom: 8 }}>
            <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: "#fff", fontSize: 30, fontWeight: "800" }}>B</Text>
            </View>
            <Text style={{ fontSize: 24, fontWeight: "800", color: C.text }}>Bayyan</Text>
          </View>
          <Field label="Email or phone">
            <Input value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" />
          </Field>
          <Field label="Password">
            <Input value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" textContentType="password" onSubmitEditing={submit} />
          </Field>
          {choose && (
            <Field label="Sign in as">
              <Chips options={choose.map((r) => [r, ROLE_LABEL[r]] as const)} value={role} onChange={setRole} />
            </Field>
          )}
          <ErrorBox message={error} />
          <Button title="Sign in" icon="log-in-outline" onPress={submit} loading={busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
