// The teal top shared by every screen opened from a tab, plus the text styles that go with it.
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { ChevronLeft } from "../lib/icons";
import { colors } from "../constants/theme";

/** Stays fixed above the ScrollView. Put a `t.top` view first inside the ScrollView to continue the teal. */
export function BackHeader({ label, onBack }: { label: string; onBack?: () => void }) {
  const router = useRouter();
  return (
    <View style={t.header}>
      <Pressable onPress={onBack ?? (() => router.back())} style={t.back} accessibilityRole="button" accessibilityLabel="Back">
        <ChevronLeft size={24} color="#fff" />
      </Pressable>
      <Text style={t.headerText}>{label}</Text>
    </View>
  );
}

export const t = StyleSheet.create({
  root:       { flex: 1, backgroundColor: "#fff" },
  header:     { flexDirection: "row", alignItems: "center", minHeight: 52, paddingHorizontal: 8, backgroundColor: colors.teal[700] },
  back:       { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  headerText: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
  top:        { backgroundColor: colors.teal[700], paddingBottom: 20, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  title:      { fontSize: 34, lineHeight: 39, letterSpacing: -1, fontFamily: "Inter_600SemiBold", color: "#fff", paddingHorizontal: 20, paddingTop: 6 },
  sub:        { fontSize: 15, lineHeight: 21, fontFamily: "Inter_400Regular", color: colors.teal[300], paddingHorizontal: 20, paddingTop: 6 },
  section:    { fontSize: 20, fontFamily: "Inter_600SemiBold", color: colors.teal[900], paddingHorizontal: 20, paddingTop: 24, paddingBottom: 6 },
  note:       { fontSize: 15, lineHeight: 21, fontFamily: "Inter_400Regular", color: colors.teal.muted, paddingHorizontal: 20, paddingVertical: 4 },
});
