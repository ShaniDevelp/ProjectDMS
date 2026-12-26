import { Ionicons } from "@expo/vector-icons";
import { useState, type ReactNode } from "react";
import { FlatList, KeyboardAvoidingView, Modal, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { C, Empty, Input, KEYBOARD_BEHAVIOR } from "./ui";

/** Full-screen searchable list. `search` is the text each row is matched on. */
export function Picker<T extends { id: number }>({
  visible,
  title,
  items,
  search,
  render,
  onPick,
  onClose,
  action,
}: {
  visible: boolean;
  title: string;
  items: T[];
  search: (x: T) => string;
  render: (x: T) => ReactNode;
  onPick: (x: T) => void;
  onClose: () => void;
  /** A row above the list, e.g. "+ New item"; gets what was typed in the search box. */
  action?: { label: string; onPress: (typed: string) => void };
}) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = needle ? items.filter((x) => search(x).toLowerCase().includes(needle)) : items;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={KEYBOARD_BEHAVIOR}>
          <View style={{ flexDirection: "row", alignItems: "center", padding: 16, gap: 12 }}>
            <Text style={{ flex: 1, fontSize: 18, fontWeight: "800", color: C.text }}>{title}</Text>
            <Pressable hitSlop={12} onPress={onClose} accessibilityLabel="Close">
              <Ionicons name="close" size={26} color={C.text} />
            </Pressable>
          </View>
          <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
            <Input value={q} onChangeText={setQ} placeholder="Search" autoFocus clearButtonMode="while-editing" />
          </View>
          <FlatList
            data={shown}
            keyExtractor={(x) => String(x.id)}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 16, gap: 8 }}
            ListHeaderComponent={
              action ? (
                <Pressable
                  onPress={() => {
                    const typed = q.trim();
                    setQ("");
                    action.onPress(typed);
                  }}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, borderWidth: 1, borderStyle: "dashed", borderColor: C.primary, padding: 14, opacity: pressed ? 0.6 : 1 })}
                >
                  <Ionicons name="add-circle-outline" size={20} color={C.primary} />
                  <Text style={{ color: C.primary, fontWeight: "700" }}>{action.label}</Text>
                </Pressable>
              ) : undefined
            }
            ListEmptyComponent={<Empty icon="search-outline" title="Nothing found" />}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => {
                  setQ("");
                  onPick(item);
                }}
                style={({ pressed }) => ({ backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 14, opacity: pressed ? 0.6 : 1 })}
              >
                {render(item)}
              </Pressable>
            )}
          />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

