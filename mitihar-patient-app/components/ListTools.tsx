// The search box and the row of filters that stay on top of a long list, on the teal area.
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Search, X } from "../lib/icons";
import { colors } from "../constants/theme";

export function SearchBar({ value, onChange, placeholder }: {
  value: string; onChange: (text: string) => void; placeholder: string;
}) {
  return (
    <View style={s.search}>
      <Search size={18} color={colors.teal.muted} />
      <TextInput
        style={s.input}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.teal.muted}
        accessibilityLabel={placeholder}
        autoCorrect={false}
        returnKeyType="search"
      />
      {!!value && (
        <Pressable style={s.clear} onPress={() => onChange("")} accessibilityRole="button" accessibilityLabel="Clear search">
          <X size={18} color={colors.teal.muted} />
        </Pressable>
      )}
    </View>
  );
}

export function Filters({ options, value, onChange }: {
  options: { key: string; label: string }[]; value: string; onChange: (key: string) => void;
}) {
  return (
    <View style={s.filters}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.filterRow}>
        {options.map(o => {
          const on = o.key === value;
          return (
            <Pressable
              key={o.key}
              style={s.filter}
              onPress={() => { Haptics.selectionAsync(); onChange(o.key); }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
            >
              <View style={[s.pill, on && { backgroundColor: "#fff" }]}>
                <Text style={[s.pillText, on && { color: colors.teal[900] }]}>{o.label}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  search:    { flexDirection: "row", alignItems: "center", gap: 10, height: 48, marginHorizontal: 12, paddingLeft: 14, borderRadius: 14, backgroundColor: "#fff" },
  input:     { flex: 1, height: 48, fontSize: 15, fontFamily: "Inter_400Regular", color: colors.teal[900] },
  clear:     { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  filters:   { height: 52 },
  filterRow: { paddingHorizontal: 12, gap: 6 },
  filter:    { minHeight: 52, justifyContent: "center" },
  pill:      { height: 36, justifyContent: "center", paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.teal[600] },
  pillText:  { fontSize: 14, fontFamily: "Inter_600SemiBold", color: "#fff" },
});
