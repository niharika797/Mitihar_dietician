import React, { useState } from "react";
import { View, Text, TextInput, Pressable, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { BirthDatePicker } from "../../components/BirthDatePicker";
import { birthDateError, HEIGHT, inRange, WEIGHT } from "../../utils/body";
import { OnboardingShell } from "../../components/shared";
import { useOnboardingStore } from "../../store/useOnboardingStore";
import { useAuthStore } from "../../store/useAuthStore";
import { colors } from "../../constants/theme";

export default function PersonalInfoScreen() {
  const router = useRouter();
  const { data, update } = useOnboardingStore();

  const [birth, setBirth] = useState({ day: data.dob_day, month: data.dob_month, year: data.dob_year });
  const [gender, setGender] = useState(data.gender);
  const [height, setHeight] = useState(data.height_cm);
  const [weight, setWeight] = useState(data.weight_kg);
  const [target, setTarget] = useState(data.target_weight_kg);

  const birthError  = birth.day && birth.month && birth.year ? birthDateError(birth.day, birth.month, birth.year) : undefined;
  const heightError = height && !inRange(height, HEIGHT) ? `Enter a height from ${HEIGHT.min} to ${HEIGHT.max} cm` : undefined;
  const weightError = weight && !inRange(weight, WEIGHT) ? `Enter a weight from ${WEIGHT.min} to ${WEIGHT.max} kg` : undefined;
  const targetError = target && !inRange(target, WEIGHT) ? `Enter a weight from ${WEIGHT.min} to ${WEIGHT.max} kg` : undefined;
  const canContinue = !!(birth.day && birth.month && birth.year && gender && height && weight)
    && !birthError && !heightError && !weightError && !targetError;
  // target_weight_kg is optional — patient may not have a goal weight

  const handleContinue = () => {
    update({ dob_day: birth.day, dob_month: birth.month, dob_year: birth.year, gender, height_cm: height, weight_kg: weight, target_weight_kg: target });
    router.push("/(onboarding)/activity-level");
  };

  return (
    <OnboardingShell step={1} totalSteps={7} title="Personal Information" onContinue={handleContinue} continueDisabled={!canContinue} onBack={async () => {
      // Log out before navigating back. Without this, isAuthenticated stays true
      // and AuthGate immediately bounces the user back to onboarding, creating
      // an infinite redirect loop with no exit.
      await useAuthStore.getState().logout();
      router.replace("/(auth)/login");
    }}>
      <View style={s.form}>
        {/* DOB pickers */}
        <View>
          <Text style={s.label}>Date of Birth</Text>
          <BirthDatePicker value={birth} onChange={setBirth} />
          {birthError && <Text style={s.error} accessibilityLiveRegion="polite">{birthError}</Text>}
        </View>

        {/* Gender */}
        <View>
          <Text style={s.label}>Gender</Text>
          <View style={s.genderRow}>
            {["Male", "Female", "Other"].map(g => (
              <Pressable key={g} onPress={() => setGender(g)} accessibilityRole="radio" accessibilityState={{ checked: gender === g }} style={[s.genderBtn, gender === g && s.genderBtnSel]}>
                <Text style={[s.genderText, gender === g && s.genderTextSel]}>{g}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Height */}
        <View>
          <Text style={s.label}>Height</Text>
          <View style={s.inputWrap}>
            <TextInput style={[s.input, { flex: 1 }]} placeholder="162" value={height} onChangeText={setHeight} keyboardType="decimal-pad" maxLength={6} accessibilityLabel="Height in centimetres" />
            <Text style={s.unit}>cm</Text>
          </View>
          {heightError && <Text style={s.error} accessibilityLiveRegion="polite">{heightError}</Text>}
        </View>

        {/* Weight */}
        <View>
          <Text style={s.label}>Current Weight</Text>
          <View style={s.inputWrap}>
            <TextInput style={[s.input, { flex: 1 }]} placeholder="74.5" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" maxLength={6} accessibilityLabel="Current weight in kilograms" />
            <Text style={s.unit}>kg</Text>
          </View>
          {weightError && <Text style={s.error} accessibilityLiveRegion="polite">{weightError}</Text>}
        </View>

        {/* Target weight */}
        <View>
          <Text style={s.label}>Target Weight <Text style={s.optional}>(optional)</Text></Text>
          <View style={s.inputWrap}>
            <TextInput style={[s.input, { flex: 1 }]} placeholder="68" value={target} onChangeText={setTarget} keyboardType="decimal-pad" maxLength={6} accessibilityLabel="Target weight in kilograms, optional" />
            <Text style={s.unit}>kg</Text>
          </View>
          {targetError
            ? <Text style={s.error} accessibilityLiveRegion="polite">{targetError}</Text>
            : <Text style={s.hint}>What's your goal weight?</Text>}
        </View>
      </View>
    </OnboardingShell>
  );
}

const s = StyleSheet.create({
  form:          { gap: 20 },
  label:         { fontSize: 14, fontFamily: "Inter_500Medium", color: colors.teal[900], marginBottom: 8 },
  optional:      { fontFamily: "Inter_400Regular", color: colors.teal.muted },
  hint:          { fontSize: 12, fontFamily: "Inter_400Regular", color: colors.teal.muted, marginTop: 4 },
  error:         { fontSize: 13, fontFamily: "Inter_400Regular", color: colors.error, marginTop: 4 },
  genderRow:     { flexDirection: "row", gap: 8 },
  genderBtn:     { flex: 1, height: 44, borderRadius: 10, borderWidth: 1.5, borderColor: colors.teal[400], alignItems: "center", justifyContent: "center", backgroundColor: "#fff" },
  genderBtnSel:  { borderColor: colors.teal[700], backgroundColor: colors.teal[700] },
  genderText:    { fontSize: 14, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  genderTextSel: { color: "#fff" },
  inputWrap:     { flexDirection: "row", alignItems: "center", borderWidth: 1.5, borderColor: colors.teal[300], borderRadius: 14, paddingHorizontal: 16 },
  input:         { height: 52, fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal[900] },
  unit:          { fontSize: 13, fontFamily: "Inter_400Regular", color: colors.teal.muted },
});
