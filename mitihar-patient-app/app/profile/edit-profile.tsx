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
import type { PatientProfile } from "../../types";
import { colors } from "../../constants/theme";
import { BirthDatePicker } from "../../components/BirthDatePicker";
import { birthDateError, HEIGHT, inRange, isoDate, toNumber, WEIGHT } from "../../utils/body";

const UNITS: Record<string, string> = { kg: "kilograms", cm: "centimetres" };
const text = (n?: number | null) => (n ? String(n) : "");

function Field({ label, hint, error, unit, ...input }: TextInputProps & { label: string; hint?: string; error?: string; unit?: string }) {
  return (
    <View style={s.field}>
      <Text style={r.title}>{label}</Text>
      <View style={[s.box, !!error && { borderColor: colors.error }]}>
        <TextInput {...input} style={s.input} accessibilityLabel={unit ? `${label} in ${UNITS[unit]}` : label} />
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
  const [phone, setPhone] = useState(profile?.phone ?? "");
  const [height, setHeight] = useState(text(profile?.height_cm));
  const [weight, setWeight] = useState(text(profile?.weight_kg));
  const [goal, setGoal] = useState(text(profile?.target_weight_kg));
  const [y, m, d] = (profile?.date_of_birth ?? "--").split("-").map(part => part && String(Number(part)));
  const [birth, setBirth] = useState({ day: d, month: m, year: y });

  // An emptied box is an error, except for the phone number and the goal weight.
  const kgError = `Enter a weight from ${WEIGHT.min} to ${WEIGHT.max} kg`;
  const errors = {
    name: name.trim() ? undefined : "Enter your name",
    phone: !phone.trim() || /^\+?[\d\s\-()]{7,20}$/.test(phone.trim()) ? undefined : "Enter a phone number, such as +91 98765 43210",
    height: height === text(profile?.height_cm) || inRange(height, HEIGHT) ? undefined : `Enter a height from ${HEIGHT.min} to ${HEIGHT.max} cm`,
    weight: weight === text(profile?.weight_kg) || inRange(weight, WEIGHT) ? undefined : kgError,
    goal: !goal.trim() || inRange(goal, WEIGHT) ? undefined : kgError,
    birth: !profile?.date_of_birth && !birth.day && !birth.month && !birth.year ? undefined
      : birth.day && birth.month && birth.year ? birthDateError(birth.day, birth.month, birth.year) : "Choose a day, month and year",
  };
  const born = birth.day && birth.month && birth.year ? isoDate(birth.day, birth.month, birth.year) : undefined;

  // Only what changed: sending the same weight again would still count as an update.
  const changes: Partial<PatientProfile> & { height?: number } = {
    ...(name.trim() !== (profile?.name ?? "") && { name: name.trim() }),
    ...(phone.trim() !== (profile?.phone ?? "") && { phone: phone.trim() || null }),
    ...(height !== text(profile?.height_cm) && { height: toNumber(height) }),
    ...(weight !== text(profile?.weight_kg) && { weight_kg: toNumber(weight) }),
    ...(goal !== text(profile?.target_weight_kg) && { target_weight_kg: goal.trim() ? toNumber(goal) : null }),
    ...(born && born !== profile?.date_of_birth && { date_of_birth: born }),
  };

  const saveMut = useMutation({
    mutationFn: () => updateProfile(changes),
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

          <Field label="Name" value={name} onChangeText={edit(setName)} maxLength={100} autoComplete="name" autoCapitalize="words" editable={!saveMut.isPending} error={errors.name} />
          <Field label="Phone" value={phone} onChangeText={edit(setPhone)} maxLength={20} keyboardType="phone-pad" autoComplete="tel" editable={!saveMut.isPending} error={errors.phone} />
          <Field label="Height" unit="cm" value={height} onChangeText={edit(setHeight)} keyboardType="decimal-pad" maxLength={6} editable={!saveMut.isPending} error={errors.height} />
          <Field
            label="Weight"
            unit="kg"
            value={weight}
            onChangeText={edit(setWeight)}
            keyboardType="decimal-pad"
            maxLength={6}
            editable={!saveMut.isPending}
            error={errors.weight}
            hint="You can change it once every 28 days."
          />
          <Field label="Goal weight" unit="kg" value={goal} onChangeText={edit(setGoal)} keyboardType="decimal-pad" maxLength={6} editable={!saveMut.isPending} error={errors.goal} hint="Leave it empty if you don't have one." />
          <View style={s.field}>
            <Text style={r.title}>Birth date</Text>
            <BirthDatePicker value={birth} onChange={v => { setBirth(v); saveMut.reset(); }} />
            {errors.birth && <Text style={s.error} accessibilityLiveRegion="polite">{errors.birth}</Text>}
          </View>

          <View style={s.save}>
            {saveMut.isError && (
              <Text style={s.error} accessibilityLiveRegion="polite">{getApiError(saveMut.error, "Your changes weren't saved. Try again.")}</Text>
            )}
            <Button
              label="Save changes"
              haptic
              loading={saveMut.isPending}
              disabled={!Object.keys(changes).length || Object.values(errors).some(Boolean)}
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
