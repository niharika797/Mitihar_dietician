import React, { useEffect, useState } from "react";
import { Alert, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Eye, EyeOff } from "../../lib/icons";
import { deleteMyAccount } from "../../services/profile";
import { getApiError } from "../../lib/getApiError";
import { useAuthStore } from "../../store/useAuthStore";
import { useBiometricStore } from "../../store/useBiometricStore";
import { AnimatedPressable, BottomSheet, Toggle, useToast } from "../../components/shared";
import { r } from "../../components/MealRow";
import { BackHeader, t } from "../../components/TealTop";
import { colors } from "../../constants/theme";

const DELETED = [
  "Your name, email and phone number are removed.",
  "Your meal logs, progress and meal plans are deleted.",
  "You can sign up again with the same email.",
];

export default function AccountScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const logout = useAuthStore(st => st.logout);
  const profile = useAuthStore(st => st.profile);
  const { enabled, hardwareAvailable, enrolled, setEnabled, checkHardware } = useBiometricStore();

  // Probe device capabilities on mount
  useEffect(() => { checkHardware(); }, []);

  // Step 1: an alert confirms intent. Step 2: this sheet asks for the password.
  const [sheet, setSheet] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const deleteMut = useMutation({
    mutationFn: () => deleteMyAccount(password),
    onSuccess: async () => {
      // Clear all local state: tokens, biometric key, profile and cached health data
      await logout();
      qc.clear();
      router.replace("/(auth)/login");
    },
  });

  const closeSheet = () => {
    if (deleteMut.isPending) return;
    Keyboard.dismiss();
    setSheet(false);
    setPassword("");
  };

  const askDelete = () => Alert.alert(
    "Delete your account?",
    "This permanently deletes your account, meal logs, progress and meal plans. It can't be undone.",
    [
      { text: "Cancel", style: "cancel" },
      {
        text: "Continue",
        style: "destructive",
        onPress: () => { setPassword(""); setShowPassword(false); deleteMut.reset(); setSheet(true); },
      },
    ],
  );

  const toggleBiometric = async (on: boolean) => {
    if (on && !enrolled) { // always allow turning it off
      showToast("Add a fingerprint in your phone's settings first.", "error");
      return;
    }
    await setEnabled(on);
    showToast(on ? "Fingerprint unlock is on" : "Fingerprint unlock is off", on ? "success" : "info");
  };

  const canDelete = !!password && !deleteMut.isPending;

  return (
    <View style={t.root}>
      <BackHeader label="Profile" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={t.top}>
          <Text style={t.title} accessibilityRole="header">Account and security</Text>
          {!!profile?.email && <Text style={t.sub}>{profile.email}</Text>}
        </View>

        <View style={{ paddingTop: 8 }}>
          {profile?.subscription_status === "inactive" && (
            <Pressable style={r.row} onPress={() => router.push("/doctor/activate")} android_ripple={{ color: colors.teal[200] }} accessibilityRole="button">
              <View style={{ flex: 1 }}>
                <Text style={r.title}>Activate your plan</Text>
                <Text style={r.sub}>Enter your doctor's code</Text>
              </View>
              <ChevronRight size={18} color={colors.teal.muted} />
            </Pressable>
          )}

          {hardwareAvailable && (
            <View style={r.row}>
              <View style={{ flex: 1 }}>
                <Text style={r.title}>Fingerprint unlock</Text>
                <Text style={r.sub}>{enrolled ? "Ask for it each time the app opens" : "Add a fingerprint in your phone's settings first"}</Text>
              </View>
              <Toggle value={enabled} label="Fingerprint unlock" onToggle={toggleBiometric} />
            </View>
          )}

          {/* The server has no password change, and its reset emails aren't sent yet. */}
          <View style={r.row} accessible>
            <View style={{ flex: 1 }}>
              <Text style={r.title}>Password</Text>
              <Text style={r.sub}>It can't be changed in the app yet</Text>
            </View>
          </View>
        </View>

        <Text style={[t.section, { paddingTop: 40 }]} accessibilityRole="header">Delete account</Text>
        <Text style={t.note}>This deletes your logs, progress and meal plans for good. It can't be undone.</Text>
        <AnimatedPressable style={s.askDelete} onPress={askDelete} accessibilityRole="button">
          <Text style={[r.title, { color: colors.error }]}>Delete my account</Text>
        </AnimatedPressable>
      </ScrollView>

      <BottomSheet open={sheet} onClose={closeSheet}>
        <View style={{ gap: 14 }}>
          <Text style={s.sheetTitle} accessibilityRole="header">Delete your account</Text>
          <View style={{ gap: 4 }}>
            {DELETED.map(line => <Text key={line} style={r.sub}>{line}</Text>)}
          </View>
          <View style={{ gap: 6 }}>
            <Text style={r.title}>Password</Text>
            <View style={[s.box, deleteMut.isError && { borderColor: colors.error }]}>
              <TextInput
                style={s.input}
                value={password}
                onChangeText={v => { setPassword(v); deleteMut.reset(); }}
                secureTextEntry={!showPassword}
                keyboardType={showPassword ? "visible-password" : "default"} // stops the keyboard learning it
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                editable={!deleteMut.isPending}
                accessibilityLabel="Password"
              />
              <Pressable
                style={s.eye}
                onPress={() => setShowPassword(v => !v)}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={20} color={colors.teal.muted} /> : <Eye size={20} color={colors.teal.muted} />}
              </Pressable>
            </View>
            {deleteMut.isError && <Text style={s.error} accessibilityLiveRegion="polite">{getApiError(deleteMut.error)}</Text>}
          </View>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <AnimatedPressable style={[s.button, s.cancel]} onPress={closeSheet} disabled={deleteMut.isPending} accessibilityRole="button">
              <Text style={r.action}>Keep account</Text>
            </AnimatedPressable>
            <AnimatedPressable
              style={[s.button, { backgroundColor: colors.error }, !canDelete && { opacity: 0.5 }]}
              onPress={() => deleteMut.mutate()}
              disabled={!canDelete}
              accessibilityRole="button"
            >
              <Text style={[r.title, { color: "#fff" }]}>{deleteMut.isPending ? "Deleting" : "Delete"}</Text>
            </AnimatedPressable>
          </View>
        </View>
      </BottomSheet>
    </View>
  );
}

const s = StyleSheet.create({
  askDelete:  { minHeight: 52, marginHorizontal: 20, marginTop: 12, borderRadius: 14, borderWidth: 1.5, borderColor: colors.error, alignItems: "center", justifyContent: "center" },
  sheetTitle: { fontSize: 20, fontFamily: "Inter_600SemiBold", color: colors.teal[900] },
  box:        { flexDirection: "row", alignItems: "center", minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[400], paddingLeft: 16 },
  input:      { flex: 1, minHeight: 50, fontSize: 16, fontFamily: "Inter_400Regular", color: colors.teal[900] },
  eye:        { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  error:      { fontSize: 13, lineHeight: 18, fontFamily: "Inter_400Regular", color: colors.error },
  button:     { flex: 1, minHeight: 52, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  cancel:     { borderWidth: 1.5, borderColor: colors.teal[400] },
});
