import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { queryClient } from "../../lib/queryClient";
import { updateProfile } from "../../services/profile";
import { useAuthStore } from "../../store/useAuthStore";
import { Button, ChipGrid, useToast } from "../../components/shared";
import { BackHeader, t } from "../../components/TealTop";
import { getApiError } from "../../lib/getApiError";
import { colors } from "../../constants/theme";
import {
  ALLERGIES, CONDITIONS, joinAllergies, NO_ALLERGY, NO_CONDITION, splitAllergies, toggleChoice,
} from "../../utils/healthChoices";

const same = (a: string[], b: string[]) => [...a].sort().join("|") === [...b].sort().join("|");

export default function HealthScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const profile = useAuthStore(st => st.profile);
  const setProfile = useAuthStore(st => st.setProfile);

  const saved = splitAllergies(profile?.food_allergies ?? []);
  const [allergies, setAllergies] = useState(saved.picked);
  const [other, setOther] = useState(saved.other);
  const [conditions, setConditions] = useState(profile?.medical_conditions ?? []);

  const newAllergies = joinAllergies(allergies, other);
  const changed = !same(newAllergies, profile?.food_allergies ?? []) || !same(conditions, profile?.medical_conditions ?? []);

  const save = useMutation({
    mutationFn: () => updateProfile({ food_allergies: newAllergies, medical_conditions: conditions }),
    onSuccess: (updated) => {
      setProfile(updated);
      queryClient.invalidateQueries({ queryKey: ["meal-plan"] });
      showToast("Saved. Unsafe dishes are hidden now, and your doctor will check a new plan.", "success");
      router.back();
    },
  });

  return (
    <View style={t.root}>
      <BackHeader label="Profile" />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={t.top}>
          <Text style={t.title} accessibilityRole="header">Allergies and conditions</Text>
          <Text style={t.sub}>A change makes a new meal plan, which your doctor checks first.</Text>
        </View>

        <Text style={t.section} accessibilityRole="header">Allergies</Text>
        <View style={s.block}>
          <ChipGrid options={[...ALLERGIES, NO_ALLERGY]} selected={newAllergies} onToggle={a => {
            setAllergies(prev => toggleChoice(prev, a, NO_ALLERGY));
            if (a === NO_ALLERGY) setOther("");
          }} />
          <TextInput
            style={s.input}
            value={other}
            onChangeText={setOther}
            placeholder="Others, such as mustard, sesame"
            placeholderTextColor={colors.teal.muted}
            accessibilityLabel="Other allergies, separated by commas"
          />
        </View>

        <Text style={t.section} accessibilityRole="header">Conditions</Text>
        <View style={s.block}>
          <ChipGrid options={[...CONDITIONS, NO_CONDITION]} selected={conditions} onToggle={c => setConditions(prev => toggleChoice(prev, c, NO_CONDITION))} />
        </View>

        <View style={[s.block, { paddingTop: 24 }]}>
          {save.isError && <Text style={s.error} accessibilityLiveRegion="polite">{getApiError(save.error, "Your changes weren't saved. Try again.")}</Text>}
          <Button label="Save changes" haptic loading={save.isPending} disabled={!changed || !newAllergies.length} onPress={() => save.mutate()} />
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  block: { paddingHorizontal: 20, paddingTop: 6, gap: 12 },
  input: { minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[400], paddingHorizontal: 16, fontSize: 16, fontFamily: "Inter_400Regular", color: colors.teal[900] },
  error: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_400Regular", color: colors.error },
});
