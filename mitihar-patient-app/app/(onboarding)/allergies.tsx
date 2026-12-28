import React, { useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { AlertTriangle, Check } from "../../lib/icons";
import { OnboardingShell, ChipGrid } from "../../components/shared";
import { useOnboardingStore } from "../../store/useOnboardingStore";
import { ALLERGIES, joinAllergies, NO_ALLERGY, splitAllergies, toggleChoice } from "../../utils/healthChoices";
import { colors } from "../../constants/theme";

export default function AllergiesScreen() {
  const router = useRouter();
  const { data, update } = useOnboardingStore();
  const saved = splitAllergies(data.food_allergies);
  const [allergies, setAllergies] = useState(saved.picked);
  const [other, setOther] = useState(saved.other);

  const toggle = (a: string) => setAllergies(prev => toggleChoice(prev, a, NO_ALLERGY));

  const canContinue = allergies.length > 0 || other.trim().length > 0;

  const handleContinue = () => {
    update({ food_allergies: joinAllergies(allergies, other) });
    router.push("/(onboarding)/dietary-preferences");
  };

  const noneSelected = allergies.includes(NO_ALLERGY) && !other.trim();

  return (
    <OnboardingShell step={5} totalSteps={7} title="Food Allergies & Intolerances" onContinue={handleContinue} continueDisabled={!canContinue}>
      <View style={s.form}>
        {/* Warning */}
        <View style={s.warning}>
          <AlertTriangle size={16} color="#B45309" />
          <Text style={s.warningText}>
            <Text style={{ fontFamily: "Inter_600SemiBold" }}>This is mandatory</Text>
            {" — affects your meal plan's safety. Select all that apply, including 'None' if clear."}
          </Text>
        </View>

        <ChipGrid options={ALLERGIES} selected={allergies} onToggle={toggle} columns={2} />

        {/* Other text input */}
        <View style={s.field}>
          <Text style={s.label}>Other (specify)</Text>
          <TextInput
            style={s.input} placeholder="e.g. Mustard, Sesame..."
            value={other} onChangeText={setOther}
            accessibilityLabel="Other allergies, separated by commas"
          />
        </View>

        {/* None */}
        <Pressable onPress={() => { toggle(NO_ALLERGY); setOther(""); }} accessibilityRole="checkbox" accessibilityState={{ checked: noneSelected }} style={[s.noneBtn, noneSelected && s.noneBtnSel]}>
          {noneSelected && <Check size={14} color={colors.teal[700]} />}
          <Text style={[s.noneText, noneSelected && s.noneTextSel]}>None of the above</Text>
        </Pressable>
      </View>
    </OnboardingShell>
  );
}

const s = StyleSheet.create({
  form:         { gap: 16 },
  warning:      { flexDirection: "row", gap: 10, alignItems: "flex-start", backgroundColor: "#FFFBEB", borderWidth: 1, borderColor: "#FCD34D", borderRadius: 8, padding: 12 },
  warningText:  { flex: 1, fontSize: 12, fontFamily: "Inter_400Regular", color: "#92400E", lineHeight: 18 },
  field:        { gap: 6 },
  label:        { fontSize: 14, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  input:        { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[300], paddingHorizontal: 16, fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal[900], backgroundColor: "#fff" },
  noneBtn:      { height: 48, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[300], backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  noneBtnSel:   { borderColor: colors.teal[700], backgroundColor: colors.teal[100] },
  noneText:     { fontSize: 14, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  noneTextSel:  { color: colors.teal[700] },
});
