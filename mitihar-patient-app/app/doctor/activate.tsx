import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Search } from "../../lib/icons";
import { activateSubscription, getMyProfile } from "../../services/profile";
import { PENDING_CODE_KEY, useAuthStore } from "../../store/useAuthStore";
import { storage } from "../../lib/storage";
import { Button, useToast } from "../../components/shared";
import { BackHeader, t } from "../../components/TealTop";
import { r } from "../../components/MealRow";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { getApiError } from "../../lib/getApiError";
import { colors } from "../../constants/theme";

// Doctors' codes have 12 characters, older ones 6. The server stores up to 20.
const MIN_CODE = 6;
const MAX_CODE = 20;

export default function ActivateScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const { setProfile, setTokens, updateAccessToken } = useAuthStore();
  const [code, setCode] = useState("");
  // A code typed at registration that didn't work then
  useEffect(() => { storage.getItemAsync(PENDING_CODE_KEY).then(c => { if (c) setCode(now => now || c); }).catch(() => {}); }, []);

  const activateMut = useMutation({
    mutationFn: async () => {
      const resp = await activateSubscription(code);
      // Audit M-5: activation issues a NEW token pair; persist BOTH or the
      // stale refresh_token dies in 7 days and forces a re-login.
      if (resp.access_token && resp.refresh_token) {
        await setTokens(resp.access_token, resp.refresh_token);
      } else if (resp.access_token) {
        await updateAccessToken(resp.access_token);
      }
      // The code is used up by now: a failed refresh must not look like a bad code.
      return getMyProfile().catch(() => resp.patient);
    },
    onSuccess: (profile) => {
      storage.deleteItemAsync(PENDING_CODE_KEY);
      setProfile(profile);
      qc.invalidateQueries({ queryKey: QUERY_KEYS.ME });
      showToast("Your plan is active", "success");
      router.replace("/doctor/connection-status");
    },
  });

  const onChange = (text: string) => {
    // Not `editable`: turning it off closes the keyboard, and a wrong code has to be retyped.
    if (activateMut.isPending) return;
    // No maxLength: it would cut a pasted "ABC-123" before the dash is removed.
    setCode(text.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, MAX_CODE));
    if (activateMut.isError) activateMut.reset();
  };

  return (
    <View style={t.root}>
      <BackHeader label="Enter a code" />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={t.top}>
          <Text style={t.title} accessibilityRole="header">Your doctor's code</Text>
          <Text style={t.sub}>Type the letters and numbers your doctor gave you.</Text>
          <TextInput
            style={s.input}
            value={code}
            onChangeText={onChange}
            autoFocus
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            returnKeyType="done"
            submitBehavior="submit"
            onSubmitEditing={() => { if (code.length >= MIN_CODE && !activateMut.isPending) activateMut.mutate(); }}
            accessibilityLabel="Code from your doctor"
          />
          {activateMut.isError && (
            <Text style={s.error} accessibilityLiveRegion="polite">
              {getApiError(activateMut.error, "Invalid code. Please check and try again.")}
            </Text>
          )}
        </View>

        <View style={{ paddingHorizontal: 12, paddingTop: 14, paddingBottom: 8 }}>
          <Button
            label="Activate my plan"
            haptic
            loading={activateMut.isPending}
            disabled={code.length < MIN_CODE}
            onPress={() => activateMut.mutate()}
          />
        </View>
        <Text style={t.note}>After this, your doctor makes your meal plan.</Text>

        <Pressable
          style={r.row}
          onPress={() => router.push("/doctor/find-doctor")}
          android_ripple={{ color: colors.teal[200] }}
          accessibilityRole="button"
        >
          <Search size={20} color={colors.teal[700]} />
          <Text style={[r.title, { flex: 1 }]}>No code? Find a doctor</Text>
          <ChevronRight size={18} color={colors.teal.muted} />
        </Pressable>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  input: { height: 64, marginHorizontal: 12, marginTop: 16, borderRadius: 14, backgroundColor: "#fff", textAlign: "center", fontSize: 24, letterSpacing: 3, fontFamily: "Inter_600SemiBold", color: colors.teal[900] },
  // White on teal: red text would be hard to read here.
  error: { fontSize: 15, lineHeight: 21, fontFamily: "Inter_600SemiBold", color: "#fff", paddingHorizontal: 20, paddingTop: 10 },
});
