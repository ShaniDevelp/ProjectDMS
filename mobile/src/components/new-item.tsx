import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { api } from "@/lib/api";
import type { OrderOptions } from "@/lib/types";
import { Button, C, ErrorBox, Field, Input } from "./ui";

type Item = OrderOptions["items"][number];

/** A salesperson adds an item that is not in the list yet (same fields as on the website); the admin completes it later. */
export function NewItemSheet({ visible, name, onClose, onSaved }: { visible: boolean; name: string; onClose: () => void; onSaved: (item: Item) => void }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      {/* Keyed by the typed name so each opening starts fresh with it filled in. */}
      {visible && <Form key={name} name={name} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function Form({ name, onClose, onSaved }: { name: string; onClose: () => void; onSaved: (item: Item) => void }) {
  const [f, setF] = useState({ name, genericName: "", pcsPerCarton: "1", sellRate: "" });
  const [hasBatch, setHasBatch] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const save = async () => {
    setError(null);
    if (!f.name.trim()) return setError("Enter the item name");
    setBusy(true);
    try {
      const item = await api<Item>("/rep/items", {
        body: {
          name: f.name.trim(),
          genericName: f.genericName.trim() || null,
          pcsPerCarton: Number(f.pcsPerCarton) || 1,
          sellRate: Number(f.sellRate) || 0,
          hasBatch,
        },
      });
      onSaved(item);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
        <Text style={{ flex: 1, fontSize: 18, fontWeight: "800", color: C.text }}>New item</Text>
        <Pressable hitSlop={12} onPress={onClose} accessibilityLabel="Close">
          <Ionicons name="close" size={26} color={C.text} />
        </Pressable>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
          <Field label="Item name *">
            <Input value={f.name} onChangeText={set("name")} placeholder="e.g. Ivax 2gm" autoFocus={!name} />
          </Field>
          <Field label="Generic name">
            <Input value={f.genericName} onChangeText={set("genericName")} placeholder="e.g. Ceftriaxone" />
          </Field>
          <Field label="Pieces per carton">
            <Input value={f.pcsPerCarton} onChangeText={(v) => set("pcsPerCarton")(v.replace(/\D/g, ""))} keyboardType="number-pad" />
          </Field>
          <Field label="Trade price (T.P) / piece">
            <Input value={f.sellRate} onChangeText={(v) => set("sellRate")(v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
          </Field>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={{ fontWeight: "600", color: C.text }}>Track batch & expiry</Text>
            <Switch value={hasBatch} onValueChange={setHasBatch} trackColor={{ true: C.primary }} />
          </View>
          <ErrorBox message={error} />
          <Button title="Save item" icon="checkmark" onPress={save} loading={busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
