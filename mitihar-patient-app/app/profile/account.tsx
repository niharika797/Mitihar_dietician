import React, { useEffect, useState } from "react";
import { Alert, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { ChevronRight, Eye, EyeOff } from "../../lib/icons";
import { deleteMyAccount } from "../../services/profile";
import { changePassword } from "../../services/auth";
import { useGoogleSignIn } from "../../lib/useGoogleSignIn";
import { passwordOk } from "../../utils/password";
import { getApiError } from "../../lib/getApiError";
import { useAuthStore } from "../../store/useAuthStore";
import { useBiometricStore } from "../../store/useBiometricStore";
import { AnimatedPressable, BottomSheet, Button, Toggle, useToast } from "../../components/shared";
import { r } from "../../components/MealRow";
import { BackHeader, t } from "../../components/TealTop";
import { colors } from "../../constants/theme";

const DELETED = [
  "Your name, email and phone number are removed.",
  "Your meal logs, progress and meal plans are deleted.",
  "You can sign up again with the same email.",
];

function PasswordBox({ label, value, onChange, isNew, error, disabled }: {
  label: string; value: string; onChange: (v: string) => void; isNew?: boolean; error?: boolean; disabled?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={r.title}>{label}</Text>
      <View style={[s.box, error && { borderColor: colors.error }]}>
        <TextInput
          style={s.input}
          value={value}
          onChangeText={onChange}
          secureTextEntry={!show}
          keyboardType={show ? "visible-password" : "default"} // stops the keyboard learning it
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={isNew ? "new-password" : "current-password"}
          editable={!disabled}
          accessibilityLabel={label}
        />
        <Pressable
          style={s.eye}
          onPress={() => setShow(v => !v)}
          accessibilityRole="button"
          accessibilityLabel={show ? "Hide password" : "Show password"}
        >
          {show ? <EyeOff size={20} color={colors.teal.muted} /> : <Eye size={20} color={colors.teal.muted} />}
        </Pressable>
      </View>
    </View>
  );
}

function PasswordSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { showToast } = useToast();
  const setTokens = useAuthStore(st => st.setTokens);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");

  const change = useMutation({
    mutationFn: async () => {
      const tokens = await changePassword(current, next);
      await setTokens(tokens.access_token, tokens.refresh_token);
    },
    onSuccess: () => { showToast("Password changed. Other phones are signed out.", "success"); close(); },
  });
  const close = () => {
    Keyboard.dismiss();
    setCurrent("");
    setNext("");
    change.reset();
    onClose();
  };

  return (
    <BottomSheet open={open} onClose={() => { if (!change.isPending) close(); }}>
      <View style={{ gap: 14 }}>
        <Text style={s.sheetTitle} accessibilityRole="header">Change your password</Text>
        <PasswordBox label="Current password" value={current} onChange={v => { setCurrent(v); change.reset(); }} error={change.isError} disabled={change.isPending} />
        <PasswordBox label="New password" value={next} onChange={setNext} isNew disabled={change.isPending} />
        <Text style={r.sub}>At least 8 characters, with a letter and a number</Text>
        {change.isError && <Text style={s.error} accessibilityLiveRegion="polite">{getApiError(change.error)}</Text>}
        <Button label="Change password" loading={change.isPending} disabled={!current || !passwordOk(next)} onPress={() => change.mutate()} />
      </View>
    </BottomSheet>
  );
}

export default function AccountScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const clearSession = useAuthStore(st => st.clearSession);
  const { getIdToken } = useGoogleSignIn();
  const [passwordSheet, setPasswordSheet] = useState(false);
  const profile = useAuthStore(st => st.profile);
  const { enabled, hardwareAvailable, enrolled, setEnabled, checkHardware } = useBiometricStore();

  // Probe device capabilities on mount
  useEffect(() => { checkHardware(); }, []);

  // Step 1: an alert confirms intent. Step 2: this sheet asks for the password.
  const [sheet, setSheet] = useState(false);
  const [password, setPassword] = useState("");

  const deleteMut = useMutation({
    mutationFn: async (how: "password" | "google") => {
      if (how === "password") {
        await deleteMyAccount({ password });
      } else {
        const google_id_token = await getIdToken();
        if (!google_id_token) return false; // closed Google's window
        await deleteMyAccount({ google_id_token });
      }
      return true;
    },
    // The account is gone, so there is nothing to tell the server. AuthGate then shows the login screen.
    onSuccess: (deleted) => deleted ? clearSession() : undefined,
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
        onPress: () => { setPassword(""); deleteMut.reset(); setSheet(true); },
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

          <Pressable style={r.row} onPress={() => setPasswordSheet(true)} android_ripple={{ color: colors.teal[200] }} accessibilityRole="button">
            <View style={{ flex: 1 }}>
              <Text style={r.title}>Change password</Text>
              {profile?.google_linked && <Text style={r.sub}>Not needed if you always sign in with Google</Text>}
            </View>
            <ChevronRight size={18} color={colors.teal.muted} />
          </Pressable>
        </View>

        <Text style={[t.section, { paddingTop: 40 }]} accessibilityRole="header">Delete account</Text>
        <Text style={t.note}>This deletes your logs, progress and meal plans for good. It can't be undone.</Text>
        <AnimatedPressable style={s.askDelete} onPress={askDelete} accessibilityRole="button">
          <Text style={[r.title, { color: colors.error }]}>Delete my account</Text>
        </AnimatedPressable>
      </ScrollView>

      <PasswordSheet open={passwordSheet} onClose={() => setPasswordSheet(false)} />

      <BottomSheet open={sheet} onClose={closeSheet}>
        <View style={{ gap: 14 }}>
          <Text style={s.sheetTitle} accessibilityRole="header">Delete your account</Text>
          <View style={{ gap: 4 }}>
            {DELETED.map(line => <Text key={line} style={r.sub}>{line}</Text>)}
          </View>
          <View style={{ gap: 6 }}>
            <PasswordBox label="Password" value={password} onChange={v => { setPassword(v); deleteMut.reset(); }} error={deleteMut.isError} disabled={deleteMut.isPending} />
            {deleteMut.isError && <Text style={s.error} accessibilityLiveRegion="polite">{getApiError(deleteMut.error)}</Text>}
          </View>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <AnimatedPressable style={[s.button, s.cancel]} onPress={closeSheet} disabled={deleteMut.isPending} accessibilityRole="button">
              <Text style={r.action}>Keep account</Text>
            </AnimatedPressable>
            <AnimatedPressable
              style={[s.button, { backgroundColor: colors.error }, !canDelete && { opacity: 0.5 }]}
              onPress={() => deleteMut.mutate("password")}
              disabled={!canDelete}
              accessibilityRole="button"
            >
              <Text style={[r.title, { color: "#fff" }]}>{deleteMut.isPending ? "Deleting" : "Delete"}</Text>
            </AnimatedPressable>
          </View>
          {profile?.google_linked && (
            <Button label="No password? Confirm with Google and delete" variant="ghost" disabled={deleteMut.isPending} onPress={() => deleteMut.mutate("google")} />
          )}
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
