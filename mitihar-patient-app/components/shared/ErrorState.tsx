import React from "react";
import { View, Text, StyleSheet } from "react-native";
import * as Haptics from "expo-haptics";
import { AnimatedPressable } from "./AnimatedPressable";
import { colors, spacing, typography } from "../../constants/theme";

interface ErrorStateProps {
  message: string;
  onRetry: () => void;
}

// The isError -> message + retry pattern that already existed, proven, in
// app/doctor/find-doctor.tsx — Home/Meals/Progress had no equivalent for
// their main data fetch (a failed request just showed nothing). Reused here
// instead of re-invented per screen.
export function ErrorState({ message, onRetry }: ErrorStateProps) {
  return (
    <View style={s.center}>
      <Text style={s.message}>{message}</Text>
      <AnimatedPressable
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          onRetry();
        }}
        accessibilityRole="button"
        style={s.retryBtn}
      >
        <Text style={s.retryText}>Try again</Text>
      </AnimatedPressable>
    </View>
  );
}

const s = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xxxl },
  message: { ...typography.bodyMedium, color: colors.teal.muted, textAlign: "center" },
  retryBtn: { minHeight: 48, justifyContent: "center", paddingHorizontal: spacing.xxl, backgroundColor: colors.teal[700], borderRadius: 14 },
  retryText: { color: colors.white, fontFamily: "Inter_600SemiBold", fontSize: 14 },
});
