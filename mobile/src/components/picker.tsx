import { Ionicons } from "@expo/vector-icons";
import { useState, type ReactNode } from "react";
import { FlatList, Modal, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { C, Empty, Input } from "./ui";

/** Full-screen searchable list. `search` is the text each row is matched on. */
export function Picker<T extends { id: number }>({
  visible,
  title,
  items,
  search,
  render,
  onPick,
  onClose,
}: {
  visible: boolean;
  title: string;
  items: T[];
  search: (x: T) => string;
  render: (x: T) => ReactNode;
  onPick: (x: T) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = needle ? items.filter((x) => search(x).toLowerCase().includes(needle)) : items;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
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
      </SafeAreaView>
    </Modal>
  );
}

