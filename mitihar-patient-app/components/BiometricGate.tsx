/**
 * Fingerprint lock. Wraps the app: nothing behind it is drawn until it is unlocked, and it locks
 * again when the app comes back after more than LOCK_AFTER_MS in the background.
 */
import React, { useEffect, useRef, useState } from "react";
import { AppState, StyleSheet, Text, View } from "react-native";
import { useAuthStore } from "../store/useAuthStore";
import { useBiometricStore } from "../store/useBiometricStore";
import { Button } from "./shared";
import { Logo } from "./Logo";
import { colors } from "../constants/theme";

// Long enough to copy a doctor's code from another app without losing your place.
const LOCK_AFTER_MS = 60_000;

export default function BiometricGate({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuthStore();
  const { enabled, isReady } = useBiometricStore();
  // Signing in with a password, or turning the lock on, counts as unlocked. Reopening the app doesn't.
  const [unlocked, setUnlocked] = useState(false);
  const [hint, setHint] = useState("");
  const asking = useRef(false);

  const mustUnlock = isAuthenticated && enabled;
  const locked = mustUnlock && !unlocked;

  useEffect(() => {
    if (isReady && !mustUnlock) setUnlocked(true);
  }, [isReady, mustUnlock]);

  useEffect(() => {
    let leftAt: number | null = null;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        leftAt = Date.now();
      } else if (state === "active" && leftAt !== null) {
        if (mustUnlock && Date.now() - leftAt > LOCK_AFTER_MS) setUnlocked(false);
        leftAt = null;
      }
    });
    return () => sub.remove();
  }, [mustUnlock]);

  const askToUnlock = async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const LocalAuth = await import("expo-local-authentication");
      const result = await LocalAuth.authenticateAsync({
        promptMessage: "Unlock Mitihar",
        cancelLabel: "Cancel",
      });
      setHint(result.success ? "" : "That didn't work. Try again.");
      if (result.success) setUnlocked(true);
    } catch {
      // Stays locked: an error must not open someone's health records.
      setHint("Your phone couldn't check your fingerprint.");
    } finally {
      asking.current = false;
    }
  };

  useEffect(() => {
    if (isReady && locked) askToUnlock();
  }, [isReady, locked]);

  if (!isReady) return null; // whether there is a lock isn't known yet
  if (!locked) return <>{children}</>;

  return (
    <View style={s.root}>
      <Logo />
      <Text style={s.title} accessibilityRole="header">Mitihar is locked</Text>
      <Text style={s.hint} accessibilityLiveRegion="polite">{hint || "Use your fingerprint to continue."}</Text>
      <View style={s.actions}>
        <Button label="Unlock" onPress={askToUnlock} />
        <Button label="Log in with your password" variant="ghost" onPress={() => useAuthStore.getState().logout()} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root:     { flex: 1, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", paddingHorizontal: 20, gap: 8 },
  title:    { fontSize: 24, fontFamily: "Inter_600SemiBold", color: colors.teal[900] },
  hint:     { fontSize: 15, lineHeight: 21, fontFamily: "Inter_400Regular", color: colors.teal.muted, textAlign: "center" },
  actions:  { alignSelf: "stretch", marginTop: 20, gap: 4 },
});
