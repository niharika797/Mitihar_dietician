import React, { useState } from "react";
import {
  View, Text, TextInput, Pressable,
  ScrollView, StyleSheet, ActivityIndicator, Linking,
} from "react-native";
import { useRouter } from "expo-router";
import { ChevronLeft, Eye, EyeOff, Plus } from "../../lib/icons";
import { useMutation } from "@tanstack/react-query";
import { storage } from "../../lib/storage";
import { PENDING_CODE_KEY, useAuthStore } from "../../store/useAuthStore";
import { useToast } from "../../components/shared";
import { registerPatient } from "../../services/auth";
import { loginPatient } from "../../services/auth";
import { getApiError } from "../../lib/getApiError";
import { passwordOk } from "../../utils/password";
import { useGoogleSignIn } from "../../lib/useGoogleSignIn";
import { colors } from "../../constants/theme";

function getStrength(pw: string): number {
  let s = 0;
  if (pw.length >= 8)          s++;
  if (/[A-Z]/.test(pw))        s++;
  if (/[0-9]/.test(pw))        s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return s;
}

const STRENGTH_COLORS = [colors.teal[300], "#DC2626", "#F59E0B", colors.teal[700], colors.teal[700]];
const STRENGTH_LABELS = ["", "Weak", "Fair", "Good", "Strong"];

export default function RegisterScreen() {
  const router = useRouter();
  const { setTokens } = useAuthStore();
  const { showToast } = useToast();
  const { signInWithGoogle } = useGoogleSignIn();
  const [googlePending, setGooglePending] = useState(false);
  const [consent, setConsent] = useState(false);

  const handleGoogleSignIn = async () => {
    if (!consent) {
      showToast("Please agree to the Terms & Privacy Policy first", "error");
      return;
    }
    setGooglePending(true);
    try {
      await signInWithGoogle(consent);
    } catch (err: any) {
      if (err?.response?.status !== 429) showToast(getApiError(err, "Google sign-in failed"), "error");
    } finally {
      setGooglePending(false);
    }
  };

  const [name, setName]               = useState("");
  const [email, setEmail]             = useState("");
  const [password, setPassword]       = useState("");
  const [showPw, setShowPw]           = useState(false);
  const [doctorCode, setDoctorCode]   = useState("");
  const [showDrCode, setShowDrCode]   = useState(false);

  const strength = getStrength(password);
  const canSubmit = name.trim().length > 0 && email.trim().length > 0 && passwordOk(password) && consent;

  const registerMut = useMutation({
    mutationFn: async () => {
      await registerPatient({
        name: name.trim(),
        email: email.trim(),
        password,
        gdpr_consent: consent,
        ...(doctorCode ? { doctor_code: doctorCode } : {}),
      });
      // Persist code so disclaimer.tsx can activate the subscription after onboarding.
      if (doctorCode) {
        await storage.setItemAsync(PENDING_CODE_KEY, doctorCode);
      }
      // Auto-login after register
      return loginPatient(email.trim(), password);
    },
    onSuccess: async (tokens) => {
      // setTokens persists tokens and flips isAuthenticated=true while profile stays null.
      // AuthGate reacts to that state change and routes to /(onboarding)/personal-info
      // because profile===null means onboarding is incomplete.
      // Do NOT call router.replace here — AuthGate owns all post-auth navigation.
      await setTokens(tokens.access_token, tokens.refresh_token);
      showToast("Account created. Next, your profile.", "success");
    },
    onError: (err: any) => {
      if (err?.response?.status === 429) return; // the "take a break" pop-up already explains it
      showToast(getApiError(err, "Registration failed. Try again."), "error");
    },
  });

  return (
    <ScrollView
      style={s.root}
      contentContainerStyle={s.scroll}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {/* Back */}
      <Pressable onPress={() => router.back()} style={s.backBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
        <ChevronLeft size={20} color={colors.teal[900]} />
      </Pressable>

      <Text style={s.heading} accessibilityRole="header">Create an account</Text>
      <Text style={s.sub}>Start your diet journey today</Text>

      <View style={s.form}>
        {/* Name */}
        <View style={s.field}>
          <Text style={s.label}>Full Name</Text>
          <TextInput
            style={s.input} placeholder="Radha Sharma"
            value={name} onChangeText={setName} accessibilityLabel="Full name" autoCapitalize="words"
          />
        </View>

        {/* Email */}
        <View style={s.field}>
          <Text style={s.label}>Email</Text>
          <TextInput
            style={s.input} placeholder="you@example.com"
            value={email} onChangeText={setEmail} accessibilityLabel="Email address" autoComplete="email" autoCorrect={false}
            keyboardType="email-address" autoCapitalize="none"
          />
        </View>

        {/* Password */}
        <View style={s.field}>
          <Text style={s.label}>Password</Text>
          <View style={s.pwRow}>
            <TextInput
              style={[s.input, { flex: 1, marginBottom: 0 }]}
              placeholder="Min. 8 characters"
              value={password} onChangeText={setPassword} accessibilityLabel="Password" autoComplete="new-password"
              secureTextEntry={!showPw} autoCapitalize="none"
            />
            <Pressable onPress={() => setShowPw(v => !v)} style={s.eyeBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel={showPw ? "Hide password" : "Show password"}>
              {showPw ? <EyeOff size={18} color={colors.teal.muted} /> : <Eye size={18} color={colors.teal.muted} />}
            </Pressable>
          </View>
          {password.length > 0 && (
            <View style={{ marginTop: 8 }}>
              <View style={s.strengthBar}>
                {[1, 2, 3, 4].map(segment => (
                  <View
                    key={segment}
                    style={[s.strengthSegment, { backgroundColor: segment <= strength ? STRENGTH_COLORS[strength] : colors.teal[300] }]}
                  />
                ))}
              </View>
              <Text style={[s.strengthLabel, { color: STRENGTH_COLORS[strength] }]}>
                {STRENGTH_LABELS[strength]}
              </Text>
            </View>
          )}
          <Text style={s.hint}>At least 8 characters, with a letter and a number</Text>
        </View>

        {/* Doctor code (optional) */}
        {!showDrCode ? (
          <Pressable onPress={() => setShowDrCode(true)} accessibilityRole="button" style={s.drCodeLink}>
            <Plus size={16} color={colors.teal[700]} />
            <Text style={s.drCodeLinkText}>Have a doctor code?</Text>
          </Pressable>
        ) : (
          <View style={s.field}>
            <Text style={s.label}>Doctor Code <Text style={s.optional}>(optional)</Text></Text>
            <TextInput
              style={s.input} placeholder="12 letters and numbers"
              value={doctorCode} onChangeText={v => setDoctorCode(v.replace(/[^A-Za-z0-9]/g, "").toUpperCase())}
              accessibilityLabel="Doctor code, optional"
              autoCapitalize="characters"
            />
            <Text style={s.hint}>Have a code from your doctor? Enter it here.</Text>
          </View>
        )}

        {/* GDPR / data-consent */}
        <Pressable onPress={() => setConsent(v => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: consent }} style={s.checkRow}>
          <View style={[s.checkbox, consent && s.checkboxSel]}>
            {consent && <Text style={s.checkmark}>✓</Text>}
          </View>
          <Text style={s.checkLabel}>
            I agree to the{" "}
            <Text style={s.link} onPress={() => Linking.openURL("https://mitihar.com/terms")}>Terms of Service</Text>
            {" "}and{" "}
            <Text style={s.link} onPress={() => Linking.openURL("https://mitihar.com/privacy")}>Privacy Policy</Text>
          </Text>
        </Pressable>

        {/* Create account */}
        <Pressable
          style={[s.primaryBtn, (!canSubmit || registerMut.isPending) && s.primaryBtnDisabled]}
          accessibilityRole="button"
          onPress={() => registerMut.mutate()}
          disabled={!canSubmit || registerMut.isPending}
        >
          {registerMut.isPending
            ? <ActivityIndicator color="#fff" />
            : <Text style={s.primaryBtnText}>Create Account</Text>}
        </Pressable>

        {/* Divider */}
        <View style={s.divider}>
          <View style={s.line} /><Text style={s.dividerText}>or</Text><View style={s.line} />
        </View>

        {/* Google */}
        <Pressable
          style={[s.googleBtn, googlePending && s.primaryBtnDisabled]}
          accessibilityRole="button"
          onPress={handleGoogleSignIn}
          disabled={googlePending}
        >
          {googlePending
            ? <ActivityIndicator color={colors.teal[900]} />
            : <Text style={s.googleText}>Continue with Google</Text>}
        </Pressable>

        <View style={s.footerRow}>
          <Text style={s.footerText}>Already have an account? </Text>
          <Pressable onPress={() => router.push("/(auth)/login")} accessibilityRole="link">
            <Text style={s.link}>Sign In</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root:               { flex: 1, backgroundColor: "#fff" },
  scroll:             { padding: 24, paddingTop: 24, flexGrow: 1 },
  backBtn:            { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.teal[100], alignItems: "center", justifyContent: "center", marginBottom: 20 },
  heading:            { fontSize: 24, fontFamily: "Inter_600SemiBold", color: colors.teal[900], marginBottom: 4 },
  sub:                { fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal.muted, marginBottom: 24 },
  form:               { gap: 16 },
  field:              { gap: 6 },
  label:              { fontSize: 14, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  optional:           { fontFamily: "Inter_400Regular", color: colors.teal.muted },
  input:              { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[300], paddingHorizontal: 16, fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal[900], backgroundColor: "#fff" },
  pwRow:              { flexDirection: "row", alignItems: "center" },
  eyeBtn:             { position: "absolute", right: 14 },
  strengthBar:        { flexDirection: "row", gap: 4 },
  strengthSegment:    { flex: 1, height: 3, borderRadius: 99 },
  strengthLabel:      { fontSize: 11, fontFamily: "Inter_500Medium", marginTop: 2 },
  hint:               { fontSize: 12, fontFamily: "Inter_400Regular", color: colors.teal.muted, marginTop: 2 },
  drCodeLink:         { flexDirection: "row", alignItems: "center", gap: 4 },
  drCodeLinkText:     { fontSize: 14, fontFamily: "Inter_500Medium", color: colors.teal[700] },
  checkRow:           { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  checkbox:           { width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: colors.teal[400], backgroundColor: "#fff", alignItems: "center", justifyContent: "center", marginTop: 1 },
  checkboxSel:        { borderColor: colors.teal[700], backgroundColor: colors.teal[700] },
  checkmark:          { color: "#fff", fontSize: 12, lineHeight: 12, fontFamily: "Inter_600SemiBold" },
  checkLabel:         { flex: 1, fontSize: 13, fontFamily: "Inter_400Regular", color: colors.teal[900], lineHeight: 18 },
  primaryBtn:         { height: 52, borderRadius: 14, backgroundColor: colors.teal[700], alignItems: "center", justifyContent: "center" },
  primaryBtnDisabled: { backgroundColor: colors.teal.muted },
  primaryBtnText:     { fontSize: 16, fontFamily: "Inter_600SemiBold", color: "#fff" },
  divider:            { flexDirection: "row", alignItems: "center", gap: 12 },
  line:               { flex: 1, height: 1, backgroundColor: colors.teal[300] },
  dividerText:        { fontSize: 12, fontFamily: "Inter_400Regular", color: colors.teal.muted },
  googleBtn:          { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[300], backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  googleText:         { fontSize: 15, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  footerRow:          { flexDirection: "row", justifyContent: "center", marginTop: 8 },
  footerText:         { fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal.muted },
  link:               { fontSize: 14, color: colors.teal[700], fontFamily: "Inter_500Medium" },
});
