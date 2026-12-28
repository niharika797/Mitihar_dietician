import React from "react";
import { View, Text, ScrollView, Pressable, StyleSheet } from "react-native";
import { ChevronLeft } from "../../lib/icons";
import { useRouter } from "expo-router";
import { colors } from "../../constants/theme";

interface OnboardingShellProps {
  step: number;
  totalSteps: number;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  onContinue: () => void;
  onSkip?: () => void;
  continueDisabled?: boolean;
  continueLabel?: string;
  onBack?: () => void;
  /** Set false to replace the ScrollView body with a plain flex View (for screens
   *  that manage their own scrolling, e.g. the disclaimer with an inner ScrollView) */
  scrollable?: boolean;
}

export function OnboardingShell({
  step, totalSteps, title, subtitle, children,
  onContinue, onSkip, continueDisabled, continueLabel = "Continue", onBack,
  scrollable = true,
}: OnboardingShellProps) {
  const router = useRouter();
  const progress = (step / totalSteps) * 100;

  const handleBack = () => {
    if (onBack) onBack();
    else router.back();
  };

  return (
    <View style={s.root}>
      {/* ── Header ── */}
      <View style={s.header}>
        <View style={s.headerRow}>
          <Pressable onPress={handleBack} style={s.backBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
            <ChevronLeft size={20} color={colors.teal[900]} />
          </Pressable>
          <Text style={s.stepText}>Step {step} of {totalSteps}</Text>
          {onSkip ? (
            <Pressable onPress={onSkip} hitSlop={8} accessibilityRole="button">
              <Text style={s.skipText}>Skip</Text>
            </Pressable>
          ) : (
            <View style={{ width: 36 }} />
          )}
        </View>
        {/* Progress bar */}
        <View style={s.track}>
          <View style={[s.fill, { width: `${progress}%` as any }]} />
        </View>
        <Text style={s.title} accessibilityRole="header">{title}</Text>
        {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
      </View>

      {/* ── Body — scrollable (default) or fixed flex View (for screens with inner scrolling) ── */}
      {scrollable ? (
        <ScrollView
          style={s.body}
          contentContainerStyle={s.bodyContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[s.body, s.bodyContent]}>
          {children}
        </View>
      )}

      {/* ── Footer CTA ── */}
      <View style={s.footer}>
        <Pressable
          onPress={onContinue}
          disabled={continueDisabled}
          accessibilityRole="button"
          style={[s.cta, continueDisabled && s.ctaDisabled]}
        >
          <Text style={[s.ctaText, continueDisabled && s.ctaTextDisabled]}>
            {continueLabel}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root:            { flex: 1, backgroundColor: "#fff" },
  header:          { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
  headerRow:       { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  backBtn:         { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.teal[100], alignItems: "center", justifyContent: "center" },
  stepText:        { fontSize: 12, fontFamily: "Inter_400Regular", color: colors.teal.muted },
  skipText:        { fontSize: 14, fontFamily: "Inter_500Medium", color: colors.teal[700] },
  track:           { height: 4, backgroundColor: colors.teal[300], borderRadius: 99, overflow: "hidden", marginBottom: 16 },
  fill:            { height: "100%", backgroundColor: colors.teal[700], borderRadius: 99 },
  title:           { fontSize: 20, fontFamily: "Inter_600SemiBold", color: colors.teal[900] },
  subtitle:        { fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal.muted, marginTop: 2 },
  body:            { flex: 1 },
  bodyContent:     { paddingHorizontal: 20, paddingVertical: 16, paddingBottom: 32 },
  footer:          { padding: 16, paddingBottom: 24, borderTopWidth: 1, borderTopColor: colors.teal[100] },
  cta:             { height: 52, borderRadius: 14, backgroundColor: colors.teal[700], alignItems: "center", justifyContent: "center" },
  ctaDisabled:     { backgroundColor: colors.gray[200] },
  ctaText:         { fontSize: 16, fontFamily: "Inter_600SemiBold", color: "#fff" },
  ctaTextDisabled: { color: colors.gray[500] },
});
