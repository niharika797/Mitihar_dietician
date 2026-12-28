import React, { useEffect } from "react";
import { View, Text, Pressable, StyleSheet, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import Svg, { Path } from "react-native-svg";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../../store/useAuthStore";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { colors } from "../../constants/theme";

function CheckCircle() {
  return (
    <View style={s.successIcon}>
      <Svg width={40} height={32} viewBox="0 0 40 32" fill="none">
        <Path d="M3 16L14 27L37 4" stroke={colors.teal[700]} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

export default function CompleteScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const profile = useAuthStore(s => s.profile);

  // Invalidate the plan cache so the Meals tab fetches fresh data when the
  // user arrives. The backend generates the plan in the background after
  // onboarding — by the time the user taps through to Meals it will be ready.
  useEffect(() => {
    qc.invalidateQueries({ queryKey: QUERY_KEYS.WEEK_PLAN });
  }, []);

  // The server's own figures, so this screen, Profile and the meal plan all agree.
  const { bmi, bmr, tdee, daily_calorie_target: target, pace_preference: pace } = profile ?? {};
  const kcal = (n: number) => `${Math.round(n).toLocaleString("en-IN")} kcal`;
  const rows = bmi && bmr && tdee && target
    ? [
        { label: "BMI",                    value: bmi.toFixed(1), note: bmi < 18.5 ? "Underweight" : bmi < 25 ? "Normal" : bmi < 30 ? "Overweight" : "Obese", highlight: false },
        { label: "Energy you use at rest", value: kcal(bmr),      note: "Also called BMR",  highlight: false },
        { label: "Energy you use in a day", value: kcal(tdee),    note: "Also called TDEE", highlight: false },
        { label: "Daily target",           value: kcal(target),   note: target < tdee ? `To lose weight at a ${pace ?? "moderate"} pace` : "", highlight: true },
      ]
    : [];

  return (
    <ScrollView style={s.root} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
      {/* Success icon */}
      <View style={s.center}>
        <CheckCircle />
        <Text style={s.heading}>Your profile is ready</Text>
        {rows.length > 0 && <Text style={s.sub}>Here's what we calculated for you</Text>}
      </View>

      {/* Stats card */}
      {rows.length > 0 && (
        <View style={s.card}>
          {rows.map((row, i) => (
            <View
              key={row.label}
              style={[s.row, row.highlight && s.rowHighlight, i < rows.length - 1 && s.rowBorder]}
            >
              <View>
                <Text style={s.rowLabel}>{row.label}</Text>
                {row.note ? <Text style={s.rowNote}>{row.note}</Text> : null}
              </View>
              <Text style={[s.rowValue, row.highlight && s.rowValueHighlight]}>{row.value}</Text>
            </View>
          ))}
        </View>
      )}

      {/*
        * NOTE: router.replace here is intentional and correct.
        * AuthGate only intercepts navigation from (auth) screens — it has
        * no handler for (onboarding) because adding one would cause AuthGate
        * to skip this screen entirely (profile is already complete at this
        * point). This is a user-initiated press, not a race-prone auto-nav.
        */}
      <Pressable
        style={s.cta}
        accessibilityRole="button"
        onPress={() => router.replace("/(tabs)")}
      >
        <Text style={s.ctaText}>Go to Home</Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root:               { flex: 1, backgroundColor: "#fff" },
  scroll:             { alignItems: "center", padding: 24, paddingTop: 24 },
  center:             { alignItems: "center", marginBottom: 28 },
  successIcon:        { width: 80, height: 80, borderRadius: 40, backgroundColor: colors.teal[100], borderWidth: 3, borderColor: colors.teal[700], alignItems: "center", justifyContent: "center", marginBottom: 20 },
  heading:            { fontSize: 24, fontFamily: "Inter_600SemiBold", color: colors.teal[700], marginBottom: 6, textAlign: "center" },
  sub:                { fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal.muted, textAlign: "center" },
  card:               { width: "100%", borderWidth: 1, borderColor: colors.teal[300], borderRadius: 14, overflow: "hidden", marginBottom: 32 },
  row:                { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 14, backgroundColor: "#fff" },
  rowHighlight:       { backgroundColor: colors.teal[100] },
  rowBorder:          { borderBottomWidth: 1, borderBottomColor: colors.teal[100] },
  rowLabel:           { fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal[900] },
  rowNote:            { fontSize: 11, fontFamily: "Inter_400Regular", color: colors.teal.muted, marginTop: 2 },
  rowValue:           { fontSize: 18, fontFamily: "Inter_600SemiBold", color: colors.teal[900] },
  rowValueHighlight:  { color: colors.teal[700] },
  cta:                { width: "100%", height: 52, borderRadius: 14, backgroundColor: colors.teal[700], alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  ctaText:            { fontSize: 16, fontFamily: "Inter_600SemiBold", color: "#fff" },
});
