import React, { useState } from "react";
import {
  View, Text, TextInput, Pressable,
  ScrollView, StyleSheet, ActivityIndicator,
} from "react-native";
import { useRouter } from "expo-router";
import { Eye, EyeOff } from "../../lib/icons";
import { useMutation } from "@tanstack/react-query";
import { useAuthStore } from "../../store/useAuthStore";
import { useToast } from "../../components/shared";
import { loginPatient } from "../../services/auth";
import { getMyProfile } from "../../services/profile";
import { storage } from "../../lib/storage";
import { SECURE_KEYS } from "../../lib/axios";
import { useGoogleSignIn } from "../../lib/useGoogleSignIn";
import { getApiError } from "../../lib/getApiError";

// ── Mitihar leaf logo (SVG-via-react-native-svg) ──────────────────────────
import Svg, { Path as SvgPath } from "react-native-svg";
import { Logo } from "../../components/Logo";
import { colors } from "../../constants/theme";
function GoogleIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <SvgPath d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
      <SvgPath d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <SvgPath d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
      <SvgPath d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </Svg>
  );
}

export default function LoginScreen() {
  const router = useRouter(); // still used for "Register" link and "Forgot password" nav
  const { loginSuccess } = useAuthStore();
  const { showToast } = useToast();
  const { signInWithGoogle } = useGoogleSignIn();

  const [email, setEmail]       = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw]     = useState(false);
  const [googlePending, setGooglePending] = useState(false);

  const handleGoogleSignIn = async () => {
    setGooglePending(true);
    try {
      const result = await signInWithGoogle();
      if (result.ok && result.passwordRemoved) {
        showToast("You sign in with Google from now on. The old password no longer works.", "info");
      }
      // cancelled: user closed the consent screen — no toast, matches a
      // no-op back-navigation on the email/password form.
    } catch (err: any) {
      if (err?.response?.status !== 429) showToast(getApiError(err, "Google sign-in failed"), "error");
    } finally {
      setGooglePending(false);
    }
  };

  const loginMut = useMutation({
    mutationFn: async () => {
      const tokens = await loginPatient(email.trim(), password);
      // Store access token before fetching profile so the axios interceptor
      // can attach it as Bearer. loginSuccess will store it again — idempotent.
      await storage.setItemAsync(SECURE_KEYS.ACCESS_TOKEN, tokens.access_token);
      const profile = await getMyProfile();
      return { tokens, profile };
    },
    onSuccess: ({ tokens, profile }) => {
      // Single atomic update — AuthGate sees isAuthenticated+profile together
      // and routes to the correct destination without any race condition.
      // Do NOT call router.replace here; AuthGate owns all post-auth navigation.
      loginSuccess(tokens.access_token, tokens.refresh_token, profile);
    },
    onError: (err: any) => {
      if (err?.response?.status === 429) return; // the "take a break" pop-up already explains it
      showToast(err?.response?.status === 401 ? "Invalid email or password" : getApiError(err), "error");
    },
  });

  const canSubmit = email.trim().length > 0 && password.length >= 6;

  return (
    <ScrollView
      style={s.root}
      contentContainerStyle={s.scroll}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {/* Logo block */}
      <View style={s.logoBlock}>
        <Logo />
        <Text style={s.appName}>Mitihar</Text>
        <Text style={s.tagline}>Your personal diet companion</Text>
      </View>

      {/* Form */}
      <View style={s.form}>
        {/* Email */}
        <View style={s.field}>
          <Text style={s.label}>Email</Text>
          <TextInput
            style={s.input}
            placeholder="you@example.com"
            value={email}
            onChangeText={setEmail}
            accessibilityLabel="Email"
            autoComplete="email"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        {/* Password */}
        <View style={s.field}>
          <Text style={s.label}>Password</Text>
          <View style={s.pwRow}>
            <TextInput
              style={[s.input, { flex: 1, marginBottom: 0 }]}
              placeholder="••••••••"
              value={password}
              onChangeText={setPassword}
              accessibilityLabel="Password"
              autoComplete="current-password"
              secureTextEntry={!showPw}
              autoCapitalize="none"
              returnKeyType="go"
              onSubmitEditing={() => { if (canSubmit && !loginMut.isPending) loginMut.mutate(); }}
            />
            <Pressable onPress={() => setShowPw(v => !v)} style={s.eyeBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel={showPw ? "Hide password" : "Show password"}>
              {showPw
                ? <EyeOff size={18} color={colors.teal.muted} />
                : <Eye    size={18} color={colors.teal.muted} />}
            </Pressable>
          </View>
          <Pressable style={s.forgotWrap} accessibilityRole="button" onPress={() => showToast("Password reset coming soon", "info")}>
            <Text style={s.forgot}>Forgot password?</Text>
          </Pressable>
        </View>

        {/* Sign in */}
        <Pressable
          style={[s.primaryBtn, (!canSubmit || loginMut.isPending) && s.primaryBtnDisabled]}
          accessibilityRole="button"
          onPress={() => loginMut.mutate()}
          disabled={!canSubmit || loginMut.isPending}
        >
          {loginMut.isPending
            ? <ActivityIndicator color="#fff" />
            : <Text style={s.primaryBtnText}>Sign In</Text>}
        </Pressable>

        {/* Divider */}
        <View style={s.divider}>
          <View style={s.line} />
          <Text style={s.dividerText}>or continue with</Text>
          <View style={s.line} />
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
            : <>
                <GoogleIcon />
                <Text style={s.googleText}>Continue with Google</Text>
              </>}
        </Pressable>

        {/* Register link */}
        <View style={s.footer}>
          <Text style={s.footerText}>Don't have an account? </Text>
          <Pressable onPress={() => router.push("/(auth)/register")} accessibilityRole="link">
            <Text style={s.link}>Register</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root:              { flex: 1, backgroundColor: "#fff" },
  scroll:            { padding: 24, paddingTop: 24, flexGrow: 1 },
  logoBlock:         { alignItems: "center", marginBottom: 36 },
  appName:           { fontSize: 24, fontFamily: "Inter_600SemiBold", color: colors.teal[700] },
  tagline:           { fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal.muted, marginTop: 2 },
  form:              { gap: 16 },
  field:             { gap: 6 },
  label:             { fontSize: 14, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  input:             { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[300], paddingHorizontal: 16, fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal[900], backgroundColor: "#fff" },
  pwRow:             { flexDirection: "row", alignItems: "center", gap: 0 },
  eyeBtn:            { position: "absolute", right: 14 },
  forgotWrap:        { alignItems: "flex-end", marginTop: 4 },
  forgot:            { fontSize: 12, color: colors.teal[700], fontFamily: "Inter_500Medium" },
  primaryBtn:        { height: 52, borderRadius: 14, backgroundColor: colors.teal[700], alignItems: "center", justifyContent: "center", marginTop: 4 },
  primaryBtnDisabled:{ backgroundColor: colors.teal.muted },
  primaryBtnText:    { fontSize: 16, fontFamily: "Inter_600SemiBold", color: "#fff" },
  divider:           { flexDirection: "row", alignItems: "center", gap: 12 },
  line:              { flex: 1, height: 1, backgroundColor: colors.teal[300] },
  dividerText:       { fontSize: 12, fontFamily: "Inter_400Regular", color: colors.teal.muted },
  googleBtn:         { height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[300], backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  googleText:        { fontSize: 15, fontFamily: "Inter_500Medium", color: colors.teal[900] },
  footer:            { flexDirection: "row", justifyContent: "center", marginTop: 8 },
  footerText:        { fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal.muted },
  link:              { fontSize: 14, color: colors.teal[700], fontFamily: "Inter_500Medium" },
});
