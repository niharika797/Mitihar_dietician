import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { Check } from "../../lib/icons";
import { OnboardingShell } from "../../components/shared";
import { useOnboardingStore } from "../../store/useOnboardingStore";
import { colors } from "../../constants/theme";

const DIET_TYPES = [
  { key: "Vegetarian",     emoji: "🥗", label: "Vegetarian only" },
  { key: "Eggetarian",     emoji: "🥚", label: "Vegetarian + Eggs (Eggetarian)" },
  { key: "Non-Vegetarian", emoji: "🍗", label: "Non-Vegetarian (Chicken, Fish, Eggs etc.)" },
];
const REGIONS = [
  { key: "North", emoji: "🫓", label: "North Indian" },
  { key: "South", emoji: "🍛", label: "South Indian" },
  { key: "East",  emoji: "🐟", label: "East Indian"  },
  { key: "West",  emoji: "🥘", label: "West Indian"  },
];
const DAYS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];

export default function DietaryPreferencesScreen() {
  const router = useRouter();
  const { data, update } = useOnboardingStore();

  const [dietType,           setDietType]           = useState(data.diet_type);
  const [nonvegMealsPerWeek, setNonvegMealsPerWeek] = useState(data.nonveg_meals_per_week || 0);
  const [region,             setRegion]             = useState(data.region    || "North");
  const [fastingDays,  setFastingDays]  = useState<string[]>(data.fasting_days ?? []);

  const toggleDay = (d: string) =>
    setFastingDays(prev => prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d]);

  const handleContinue = () => {
    update({
      diet_type: dietType,
      region,
      fasting_days: fastingDays,
      nonveg_meals_per_week: nonvegMealsPerWeek
    });
    router.push("/(onboarding)/disclaimer");
  };

  return (
    <OnboardingShell step={6} totalSteps={7} title="Dietary Preferences" onContinue={handleContinue} continueDisabled={!dietType || (dietType === "Non-Vegetarian" && !nonvegMealsPerWeek)}>
      <View style={s.form}>
        {/* Diet type */}
        <View>
          <Text style={s.sectionLabel}>Diet Type</Text>
          <View style={s.dietList}>
            {DIET_TYPES.map(dt => {
              const sel = dietType === dt.key;
              return (
                <Pressable 
                  key={dt.key} 
                  accessibilityRole="radio" accessibilityState={{ checked: sel }}
                  onPress={() => {
                    setDietType(dt.key);
                    if (dt.key !== "Non-Vegetarian") setNonvegMealsPerWeek(0);
                  }} 
                  style={[s.dietCard, sel && s.dietCardSel]}
                >
                  <Text style={s.dietEmoji}>{dt.emoji}</Text>
                  <Text style={s.dietLabel}>{dt.label}</Text>
                  {sel && <Check size={18} color={colors.teal[700]} style={{ marginLeft: "auto" }} />}
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Non-veg meals count follow-up */}
        {dietType === "Non-Vegetarian" && (
          <View>
            <Text style={s.sectionLabel}>How many non-veg meals per week?</Text>
            <View style={s.numRow}>
              {[1, 2, 3, 4, 5].map(num => {
                const sel = nonvegMealsPerWeek === num;
                return (
                  <Pressable 
                    key={num} 
                    accessibilityRole="radio" accessibilityState={{ checked: sel }}
                    accessibilityLabel={`${num === 5 ? "5 or more" : num} non-vegetarian meals a week`}
                    onPress={() => setNonvegMealsPerWeek(num)} 
                    style={[s.numBtn, sel && s.numBtnSel]}
                  >
                    <Text style={[s.numBtnText, sel && s.numBtnTextSel]}>
                      {num === 5 ? "5+" : num}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {/* Region */}
        <View>
          <Text style={s.sectionLabel}>Regional Preference</Text>
          <View style={s.regionGrid}>
            {REGIONS.map(r => {
              const sel = region === r.key;
              return (
                <Pressable key={r.key} accessibilityRole="radio" accessibilityState={{ checked: sel }} accessibilityLabel={r.label} onPress={() => setRegion(r.key)} style={[s.regionBtn, sel && s.regionBtnSel]}>
                  <Text style={s.regionEmoji}>{r.emoji}</Text>
                  <Text style={[s.regionText, sel && s.regionTextSel]}>{r.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Fasting days */}
        <View>
          <Text style={s.sectionLabel}>Fasting Days <Text style={s.optional}>(optional)</Text></Text>
          <View style={s.daysRow}>
            {DAYS.map(d => {
              const sel = fastingDays.includes(d);
              return (
                <Pressable key={d} accessibilityRole="checkbox" accessibilityState={{ checked: sel }} accessibilityLabel={d} onPress={() => toggleDay(d)} style={[s.dayBtn, sel && s.dayBtnSel]}>
                  <Text style={[s.dayText, sel && s.dayTextSel]}>{d[0]}</Text>
                </Pressable>
              );
            })}
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: fastingDays.length === 0 }} accessibilityLabel="No fasting days" onPress={() => setFastingDays([])} style={[s.noneDay, fastingDays.length === 0 && s.noneDaySel]}>
              <Text style={s.noneDayText}>None</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </OnboardingShell>
  );
}

const s = StyleSheet.create({
  form:          { gap: 22 },
  sectionLabel:  { fontSize: 14, fontFamily: "Inter_500Medium", color: colors.teal[900], marginBottom: 10 },
  optional:      { fontFamily: "Inter_400Regular", color: colors.teal.muted },
  dietList:      { gap: 8 },
  dietCard:      { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[300], backgroundColor: "#fff" },
  dietCardSel:   { borderColor: colors.teal[700], backgroundColor: colors.teal[100] },
  dietEmoji:     { fontSize: 20 },
  dietLabel:     { fontSize: 15, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  regionGrid:    { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  regionBtn:     { flexBasis: "47%", height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[300], backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  regionBtnSel:  { borderColor: colors.teal[700], backgroundColor: colors.teal[100] },
  regionEmoji:   { fontSize: 18 },
  regionText:    { fontSize: 13, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  regionTextSel: { color: colors.teal[700] },
  daysRow:       { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  dayBtn:        { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: colors.teal[300], backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  dayBtnSel:     { borderColor: colors.teal[700], backgroundColor: colors.teal[700] },
  dayText:       { fontSize: 13, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  dayTextSel:    { color: "#fff" },
  noneDay:       { height: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1.5, borderColor: colors.teal[300], backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  noneDaySel:    { backgroundColor: colors.teal[100] },
  noneDayText:   { fontSize: 13, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  numRow:        { flexDirection: "row", gap: 8 },
  numBtn:        { flex: 1, height: 44, borderRadius: 10, borderWidth: 1.5, borderColor: colors.teal[300], backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  numBtnSel:     { borderColor: colors.teal[700], backgroundColor: colors.teal[100] },
  numBtnText:    { fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.teal[900] },
  numBtnTextSel: { color: colors.teal[700] },
});
