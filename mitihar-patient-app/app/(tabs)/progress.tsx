import React, { useState, useCallback } from "react";
import { ActivityIndicator, Alert, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CopilotStep, walkthroughable } from "react-native-copilot";
import * as Haptics from "expo-haptics";
import { Flame } from "../../lib/icons";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { localDate } from "../../lib/localDate";
import { getApiError } from "../../lib/getApiError";
import { getTodaySummary, logWeight, getWeightHistory, getStreak, getWeeklyReport } from "../../services/progress";
import { getRequestStatus } from "../../services/profile";
import { useAuthStore } from "../../store/useAuthStore";
import { useProgressStore } from "../../store/useProgressStore";
import { BottomSheet, useToast, ErrorState, AnimatedPressable } from "../../components/shared";
import { r } from "../../components/MealRow";
import { DoctorHero } from "../../components/NextMealHero";
import { WeekDays, WeightChart, shortDate } from "../../components/ProgressCharts";
import { WeightWheel } from "../../components/WeightWheel";
import { colors } from "../../constants/theme";
import { WEIGHT } from "../../utils/body";
import type { WeightEntry } from "../../types";

// View forwards its ref, which react-native-copilot needs to measure the header.
const CopilotView = walkthroughable(View);

const MIN_KG = WEIGHT.min, MAX_KG = WEIGHT.max;
const oneDecimal = (kg: number) => Math.round(kg * 10) / 10;

const isLapsed = (e: unknown) => (e as any)?.response?.status === 402;
const spinner = <ActivityIndicator color={colors.teal[700]} style={{ marginVertical: 48 }} />;

export default function ProgressScreen() {
  const qc = useQueryClient();
  const { showToast } = useToast();
  const profile = useAuthStore(st => st.profile);
  const setProfile = useAuthStore(st => st.setProfile);
  const hydrateSummary = useProgressStore(st => st.hydrateSummary);
  const isSubscribed = profile?.subscription_status === "active";

  const [weightSheet, setWeightSheet] = useState(false);
  const [startWeight, setStartWeight] = useState(50); // what the sheet opened at
  const [wheelWeight, setWheelWeight] = useState(50);
  const [wheelMoving, setWheelMoving] = useState(false);
  const [typed, setTyped] = useState<string | null>(null); // null: the wheel is showing
  const [opened, setOpened] = useState(0);

  // Every /progress endpoint answers 402 without a subscription.
  const { data: today } = useQuery({
    queryKey: QUERY_KEYS.TODAY,
    queryFn: getTodaySummary,
    enabled: isSubscribed,
    refetchInterval: (q) => isLapsed(q.state.error) ? false : 60_000,
  });

  const { data: weights, isLoading: weightsLoading, refetch: refetchWeights } = useQuery({
    queryKey: QUERY_KEYS.WEIGHT_HISTORY(365),
    queryFn: () => getWeightHistory(365),
    enabled: isSubscribed,
  });

  const { data: streakData } = useQuery({
    queryKey: QUERY_KEYS.STREAK,
    queryFn: getStreak,
    staleTime: 1000 * 60 * 5,
    enabled: isSubscribed,
  });

  // Last 7 days, oldest first, ending today
  const { data: week, isLoading: weekLoading, refetch: refetchWeek } = useQuery({
    queryKey: QUERY_KEYS.WEEKLY_REPORT,
    queryFn: getWeeklyReport,
    enabled: isSubscribed,
  });

  const { data: reqStatus, isFetched: reqFetched } = useQuery({
    queryKey: QUERY_KEYS.REQUEST_STATUS,
    queryFn: getRequestStatus,
    enabled: !!profile && !isSubscribed,
  });

  React.useEffect(() => { if (today) hydrateSummary(today); }, [today]);

  useFocusEffect(useCallback(() => {
    qc.invalidateQueries({ queryKey: QUERY_KEYS.TODAY });
    qc.invalidateQueries({ queryKey: QUERY_KEYS.WEIGHT_HISTORY(365) });
  }, [qc]));

  // New accounts start with a weight of 0, meaning none yet.
  const currentWeight = weights?.[weights.length - 1]?.weight_kg ?? profile?.weight_kg ?? 0;
  const targetWeight = profile?.target_weight_kg ?? null;
  const toGoal = targetWeight === null ? 0 : Math.abs(currentWeight - targetWeight);
  const recent = (weights ?? []).slice(-7);

  const newWeight = typed === null ? wheelWeight : oneDecimal(Number(typed.replace(",", ".")));
  const validWeight = newWeight >= MIN_KG && newWeight <= MAX_KG;
  const canSave = validWeight && !wheelMoving;
  const change = newWeight - currentWeight;

  const weightMut = useMutation({
    mutationFn: (w: number) => logWeight(w),
    onSuccess: (_, w) => {
      const date = localDate();
      qc.setQueryData<WeightEntry[]>(QUERY_KEYS.WEIGHT_HISTORY(365), old =>
        old && [...old.filter(e => e.date !== date), { date, weight_kg: w }]);
      if (profile) setProfile({ ...profile, weight_kg: w });
      qc.invalidateQueries({ queryKey: QUERY_KEYS.WEIGHT_HISTORY(365) });
      qc.invalidateQueries({ queryKey: QUERY_KEYS.TODAY }); // the calorie target follows the weight
      Keyboard.dismiss();
      setWeightSheet(false);
      showToast("Weight saved", "success");
    },
    onError: (err) => showToast(getApiError(err, "Your weight wasn't saved. Try again."), "error"),
  });

  const openSheet = () => {
    const start = Math.min(MAX_KG, Math.max(MIN_KG, oneDecimal(currentWeight || 50)));
    setStartWeight(start);
    setWheelWeight(start);
    setWheelMoving(false);
    setTyped(null);
    setOpened(n => n + 1);
    setWeightSheet(true);
  };

  const save = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (newWeight !== startWeight) return weightMut.mutate(newWeight);
    // Nothing was changed: ask, because a tap by mistake would block updates for 28 days.
    Alert.alert(`Is your weight ${newWeight} kg?`, "You can only update it once every 28 days.", [
      { text: "Go back", style: "cancel" },
      { text: "Save", onPress: () => weightMut.mutate(newWeight) },
    ]);
  };

  let hero: React.ReactNode;
  if (!profile || (isSubscribed ? weightsLoading : !reqFetched)) {
    hero = <ActivityIndicator color="#fff" style={{ marginVertical: 48 }} />;
  } else if (!isSubscribed) {
    hero = <DoctorHero requestStatus={reqStatus?.status} hasDoctor={!!profile.doctor_id} />;
  } else {
    hero = (
      <>
        <Text style={s.title} accessibilityRole="header">{currentWeight ? `${currentWeight} kg` : "Add your weight"}</Text>
        <Text style={s.sub}>
          {!currentWeight ? (targetWeight === null ? "You haven't added it yet." : `Your goal is ${targetWeight} kg`)
            : targetWeight === null ? "Your weight now. No goal set."
            : toGoal < 0.05 ? `You're at your goal of ${targetWeight} kg`
            : `${toGoal.toFixed(1)} kg from your goal of ${targetWeight} kg`}
        </Text>
        <AnimatedPressable style={s.update} onPress={openSheet} accessibilityRole="button">
          <Text style={s.updateText}>{currentWeight ? "Update weight" : "Add weight"}</Text>
        </AnimatedPressable>
      </>
    );
  }

  const daysLogged = Object.values(week ?? {}).filter(d => d.calories_consumed > 0).length;

  return (
    <View style={s.root}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={s.top}>
          <CopilotStep text="Track your weight, streaks, and macros over time." order={3} name="progress">
            <CopilotView style={s.header}>
              <Text style={s.headerText}>Progress</Text>
            </CopilotView>
          </CopilotStep>
          {hero}
        </View>

        {isSubscribed ? (
          <>
            <Text style={s.section} accessibilityRole="header">Last 7 days</Text>
            {week ? (
              <>
                <Text style={s.note}>Food logged on {daysLogged} of 7 days</Text>
                <WeekDays report={week} />
              </>
            ) : weekLoading ? spinner : (
              <ErrorState message="Your week didn't load." onRetry={() => refetchWeek()} />
            )}

            {streakData && (
              <View style={[r.row, s.streak]}>
                <Flame size={20} color={colors.teal[700]} />
                <View style={{ flex: 1 }}>
                  <Text style={r.title}>{streakData.streak_days}-day streak</Text>
                  <Text style={r.sub}>{streakData.streak_days ? "Log food every day to keep it going" : "Log food today to start one"}</Text>
                </View>
              </View>
            )}

            <Text style={s.section} accessibilityRole="header">Weight over time</Text>
            {weights ? (
              recent.length > 1 ? <WeightChart entries={recent} /> : (
                <Text style={s.note}>
                  {recent.length
                    ? `${recent[0].weight_kg} kg on ${shortDate(recent[0].date)}. A chart shows here once there are two updates.`
                    : "No updates yet. Your weight changes will show here."}
                </Text>
              )
            ) : weightsLoading ? spinner : (
              <ErrorState message="Your weight history didn't load." onRetry={() => refetchWeights()} />
            )}
          </>
        ) : !!currentWeight && (
          <View style={[r.row, { marginTop: 8 }]}>
            <View style={{ flex: 1 }}>
              <Text style={r.title}>Weight</Text>
              {targetWeight !== null && <Text style={r.sub}>Goal {targetWeight} kg</Text>}
            </View>
            <Text style={r.value}>{currentWeight} kg</Text>
          </View>
        )}
      </ScrollView>

      <BottomSheet open={weightSheet} onClose={() => { Keyboard.dismiss(); setWeightSheet(false); }} scroll={false}>
        <View style={{ gap: 16 }}>
          <View>
            <Text style={sh.title}>{currentWeight ? "Update your weight" : "Add your weight"}</Text>
            <Text style={r.sub}>You can do this once every 28 days.</Text>
          </View>
          {typed === null ? (
            <View pointerEvents={weightMut.isPending ? "none" : "auto"}>
              <WeightWheel
                key={opened}
                value={wheelWeight}
                min={MIN_KG}
                max={MAX_KG}
                onChange={setWheelWeight}
                onMoving={setWheelMoving}
                onType={() => { setWheelMoving(false); setTyped(String(wheelWeight)); }}
              />
            </View>
          ) : (
            <View>
              <View style={sh.inputRow}>
                <TextInput
                  style={sh.input}
                  value={typed}
                  onChangeText={setTyped}
                  keyboardType="decimal-pad"
                  maxLength={6}
                  autoFocus
                  selectTextOnFocus
                  editable={!weightMut.isPending}
                  accessibilityLabel="Weight in kilograms"
                />
                <Text style={sh.unit}>kg</Text>
              </View>
              {!!typed && !validWeight && <Text style={[sh.change, { marginTop: 8 }]}>Enter a weight from {MIN_KG} to {MAX_KG} kg</Text>}
              <Pressable
                style={sh.link}
                disabled={weightMut.isPending}
                onPress={() => { Keyboard.dismiss(); if (validWeight) setWheelWeight(newWeight); setTyped(null); }}
                accessibilityRole="button"
              >
                <Text style={sh.linkText}>Scroll instead</Text>
              </Pressable>
            </View>
          )}
          {currentWeight > 0 && (
            <Text style={sh.change}>
              {!canSave ? " " : Math.abs(change) < 0.05 ? "Same as before" : `${Math.abs(change).toFixed(1)} kg ${change < 0 ? "less" : "more"} than before`}
            </Text>
          )}
          <AnimatedPressable
            style={[sh.cta, !canSave && { opacity: 0.5 }]}
            disabled={!canSave || weightMut.isPending}
            onPress={save}
            accessibilityRole="button"
          >
            {weightMut.isPending ? <ActivityIndicator color="#fff" /> : <Text style={sh.ctaText}>{canSave ? `Save ${newWeight.toFixed(1)} kg` : "Save"}</Text>}
          </AnimatedPressable>
        </View>
      </BottomSheet>
    </View>
  );
}

const SEMI = "Inter_600SemiBold";
const REG = "Inter_400Regular";
const INK = colors.teal[900];

const s = StyleSheet.create({
  root:       { flex: 1, backgroundColor: "#fff" },
  top:        { backgroundColor: colors.teal[700], paddingBottom: 20, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  header:     { minHeight: 48, justifyContent: "center", paddingHorizontal: 20, marginTop: 6 },
  headerText: { fontSize: 15, fontFamily: SEMI, color: "#fff" },
  title:      { fontSize: 34, lineHeight: 39, letterSpacing: -1, fontFamily: SEMI, color: "#fff", paddingHorizontal: 20, paddingTop: 6 },
  sub:        { fontSize: 15, lineHeight: 21, fontFamily: REG, color: colors.teal[300], paddingHorizontal: 20, paddingTop: 6 },
  update:     { alignSelf: "flex-start", minHeight: 48, justifyContent: "center", marginLeft: 20, marginTop: 16, paddingHorizontal: 20, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[400] },
  updateText: { fontSize: 15, fontFamily: SEMI, color: "#fff" },
  section:    { fontSize: 20, fontFamily: SEMI, color: INK, paddingHorizontal: 20, paddingTop: 24 },
  note:       { fontSize: 15, lineHeight: 21, fontFamily: REG, color: colors.teal.muted, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  streak:     { borderTopWidth: 1, borderTopColor: colors.teal[200] },
});

const sh = StyleSheet.create({
  title:    { fontSize: 20, fontFamily: SEMI, color: INK },
  inputRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  input:    { minWidth: 120, fontSize: 36, fontFamily: SEMI, color: INK, textAlign: "center", borderBottomWidth: 2, borderBottomColor: colors.teal[700], paddingVertical: 6 },
  unit:     { fontSize: 15, fontFamily: REG, color: colors.teal.muted },
  change:   { fontSize: 15, fontFamily: REG, color: colors.teal.muted, textAlign: "center" },
  link:     { minHeight: 48, alignItems: "center", justifyContent: "center" },
  linkText: { fontSize: 15, fontFamily: SEMI, color: colors.teal[700] },
  cta:      { minHeight: 52, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.teal[700] },
  ctaText:  { fontSize: 15, fontFamily: SEMI, color: "#fff" },
});
