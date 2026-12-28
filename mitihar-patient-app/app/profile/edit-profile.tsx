import React, { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateProfile } from "../../services/profile";
import { useAuthStore } from "../../store/useAuthStore";
import { Button, useToast } from "../../components/shared";
import { r } from "../../components/MealRow";
import { BackHeader, t } from "../../components/TealTop";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { getApiError } from "../../lib/getApiError";
import { colors } from "../../constants/theme";

function Field({ label, hint, error, unit, ...input }: TextInputProps & { label: string; hint?: string; error?: string; unit?: string }) {
  return (
    <View style={s.field}>
      <Text style={r.title}>{label}</Text>
      <View style={[s.box, !!error && { borderColor: colors.error }]}>
        <TextInput {...input} style={s.input} accessibilityLabel={unit ? `${label} in kilograms` : label} />
        {!!unit && <Text style={r.sub}>{unit}</Text>}
      </View>
      {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : !!hint && <Text style={r.sub}>{hint}</Text>}
    </View>
  );
}

export default function EditProfileScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const profile = useAuthStore(st => st.profile);
  const setProfile = useAuthStore(st => st.setProfile);

  const [name, setName] = useState(profile?.name ?? "");
  const [weight, setWeight] = useState(profile?.weight_kg ? String(profile.weight_kg) : "");

  const newName = name.trim();
  const newWeight = Number(weight.replace(",", "."));
  const nameChanged = newName !== (profile?.name ?? "");
  const weightChanged = weight.trim() === "" ? !!profile?.weight_kg : newWeight !== profile?.weight_kg;
  const nameError = newName ? undefined : "Enter your name";
  // Same limits as the Progress tab.
  const weightError = weightChanged && !(newWeight >= 20 && newWeight <= 300) ? "Enter a weight from 20 to 300 kg" : undefined;

  const saveMut = useMutation({
    mutationFn: () => updateProfile({
      ...(nameChanged && { name: newName }),
      ...(weightChanged && { weight_kg: newWeight }),
    }),
    onSuccess: (updated) => {
      setProfile(updated);
      qc.invalidateQueries({ queryKey: QUERY_KEYS.ME });
      qc.invalidateQueries({ queryKey: QUERY_KEYS.PROGRESS }); // the weight history and calorie target follow the weight
      showToast("Profile saved", "success");
    },
  });
  const edit = (set: (v: string) => void) => (v: string) => { set(v); saveMut.reset(); };

  return (
    <View style={t.root}>
      <BackHeader label="Profile" />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 32 }}>
          <View style={t.top}>
            <Text style={t.title} accessibilityRole="header">Edit profile</Text>
          </View>

          <Field label="Name" value={name} onChangeText={edit(setName)} maxLength={100} autoComplete="name" autoCapitalize="words" editable={!saveMut.isPending} error={nameError} />
          <Field
            label="Weight"
            unit="kg"
            value={weight}
            onChangeText={edit(setWeight)}
            keyboardType="decimal-pad"
            maxLength={6}
            editable={!saveMut.isPending}
            error={weightError}
            hint="You can change it once every 28 days."
          />

          <View style={s.save}>
            {saveMut.isError && (
              <Text style={s.error} accessibilityLiveRegion="polite">{getApiError(saveMut.error, "Your changes weren't saved. Try again.")}</Text>
            )}
            <Button
              label="Save changes"
              haptic
              loading={saveMut.isPending}
              disabled={!(nameChanged || weightChanged) || !!nameError || !!weightError}
              onPress={() => saveMut.mutate(undefined, { onSuccess: () => router.back() })}
            />
          </View>

          <Text style={t.section} accessibilityRole="header">Can't be changed here</Text>
          <View style={r.row} accessible>
            <View style={{ flex: 1 }}>
              <Text style={r.title}>Email</Text>
              <Text style={r.sub}>{profile?.email ?? "Not set"}</Text>
            </View>
          </View>
          {/* The server ignores target_weight_kg and phone in PUT /users/me, so neither is a field. */}
          <View style={r.row} accessible>
            <Text style={[r.title, { flex: 1 }]}>Goal weight</Text>
            <Text style={r.value}>{profile?.target_weight_kg ? `${profile.target_weight_kg} kg` : "Not set"}</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const s = StyleSheet.create({
  field: { paddingHorizontal: 20, paddingTop: 20, gap: 6 },
  box:   { flexDirection: "row", alignItems: "center", minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[400], paddingHorizontal: 16 },
  input: { flex: 1, minHeight: 50, paddingVertical: 8, fontSize: 16, fontFamily: "Inter_400Regular", color: colors.teal[900] },
  error: { fontSize: 13, lineHeight: 18, fontFamily: "Inter_400Regular", color: colors.error },
  save:  { paddingHorizontal: 20, paddingTop: 20, gap: 10 },
});
