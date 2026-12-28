import React, { useRef, useState } from "react";
import {
  View, Text, ScrollView, Pressable, StyleSheet, ActivityIndicator, TextInput, useWindowDimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, CalendarClock, ChevronRight, Cookie, CupSoda, Flame, Stethoscope } from "../../lib/icons";
import * as Haptics from "expo-haptics";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { localDate } from "../../lib/localDate";
import { getTodaySummary, logMeal, getStreak } from "../../services/progress"; // Audit C-6: added getStreak
import { getWeeklyPlan } from "../../services/meals";
import { getRequestStatus, getMyProfile, getMyVisit, getPendingVisits } from "../../services/profile";
import { getDailyChoices, getBeverages, type Beverage } from "../../services/meals";
import { useAuthStore } from "../../store/useAuthStore";
import { useProgressStore } from "../../store/useProgressStore";
import { BottomSheet, useToast, ErrorState, AnimatedPressable } from "../../components/shared";
import GlassBowl from "../../components/GlassBowl";
import { MealRow, r } from "../../components/MealRow";
import { DoctorHero, HeroMessage, MEALS, NextMealHero, mealForHour, type MealType } from "../../components/NextMealHero";
import PantrySection from "../../components/PantrySection";
import ShoppingListSection from "../../components/ShoppingListSection";
import PendingVisitSection from "../../components/PendingVisitSection";
import { colors } from "../../constants/theme";
import type { WeekResponseV2 } from "../../types";
import { CopilotStep, walkthroughable } from "react-native-copilot";

// ── HomeHeader ─────────────────────────────────────────────────────────────────
interface HomeHeaderProps {
  streak?: number; // undefined until loaded
  waiting: boolean; // something needs an answer from the patient
  onBellPress: () => void;
}

// forwardRef: react-native-copilot's walkthroughable() attaches a ref to
// measure this component's position on screen. A plain function component
// silently drops an incoming ref (nothing forwards it to a real View), which
// left CopilotStep's measure() polling forever and the tour never appearing.
// No entrance animation: on the Vivo test phone it sometimes froze partway,
// leaving the header on top of the dish name.
const HomeHeader = React.forwardRef<View, HomeHeaderProps>(function HomeHeader(
  { streak, waiting, onBellPress },
  ref,
) {
  return (
    <View ref={ref} style={s.header}>
      <View>
        <Text style={s.date}>
          {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
        </Text>
        <View style={[s.streak, streak === undefined && { opacity: 0 }]}>
          <Flame size={14} color={colors.teal[300]} />
          <Text style={s.streakText}>{streak ?? 0}-day streak</Text>
        </View>
      </View>
      <AnimatedPressable onPress={onBellPress} style={s.bell} accessibilityRole="button" accessibilityLabel={waiting ? "Notifications, something needs you" : "Notifications"}>
        <Bell size={20} color="#fff" />
        {waiting && <View style={s.badge} />}
      </AnimatedPressable>
    </View>
  );
});
const CopilotHomeHeader = walkthroughable(HomeHeader);

// ── NextVisitCard ──────────────────────────────────────────────────────────────
// Shows the patient's upcoming 15-day follow-up date derived from cycle_start.
// Only rendered when the patient has an active doctor subscription.
function NextVisitCard({ cycleStart }: { cycleStart: string }) {
  const followUp = new Date(cycleStart);
  followUp.setDate(followUp.getDate() + 15);
  const now = new Date();
  const diffMs = followUp.getTime() - now.getTime();
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  const dateStr = followUp.toLocaleDateString("en-IN", {
    weekday: "short", day: "numeric", month: "long",
  });

  let statusText = `In ${diffDays} days`;
  let color: string = colors.teal.muted;
  if (diffDays < 0) {
    statusText = "Overdue. Please visit your doctor.";
    color = colors.error;
  } else if (diffDays === 0) {
    statusText = "Today";
    color = colors.warm[700];
  } else if (diffDays <= 3) {
    statusText = diffDays === 1 ? "Tomorrow" : `In ${diffDays} days`;
    color = colors.warm[700];
  }

  return (
    <View style={r.row}>
      <CalendarClock size={20} color={colors.teal[700]} />
      <View style={{ flex: 1 }}>
        <Text style={r.title}>Next follow-up</Text>
        <Text style={[r.sub, { color }]}>{dateStr}. {statusText}</Text>
      </View>
    </View>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const profile = useAuthStore(s => s.profile);
  const setProfile = useAuthStore(s => s.setProfile);
  const hydrateSummary = useProgressStore(s => s.hydrateSummary);

  // ── Poll for doctor approval while subscription is inactive ─────────────
  // Runs silently in the background so patients don't need to watch
  // the connection-status screen. When the doctor accepts, the profile
  // refreshes automatically and the subscription banner appears.
  const isPending = profile?.subscription_status !== "active" && !!profile;
  const { data: reqStatus, isFetched: reqFetched } = useQuery({
    queryKey: QUERY_KEYS.REQUEST_STATUS,
    queryFn: getRequestStatus,
    enabled: isPending,
    refetchInterval: isPending ? 30_000 : false,
    refetchIntervalInBackground: false,
  });

  // When status becomes 'accepted', refresh the full profile
  const prevReqStatus = React.useRef<string | null>(null);
  React.useEffect(() => {
    const current = reqStatus?.status;
    if (prevReqStatus.current === "pending" && current === "accepted") {
      getMyProfile().then((p) => {
        setProfile(p);
        qc.invalidateQueries({ queryKey: QUERY_KEYS.ME });
        qc.invalidateQueries({ queryKey: QUERY_KEYS.WEEK_PLAN });
        showToast("Your doctor accepted your request", "success");
      }).catch(() => {});
    }
    prevReqStatus.current = current ?? null;
  }, [reqStatus?.status]);

  const [snackSheet, setSnackSheet] = useState(false);
  const [snackCals, setSnackCals] = useState("100");
  const [beverageSheet, setBeverageSheet] = useState(false);

  // ── Server data ──────────────────────────────────────────────────────────
  const { data: today, isLoading: todayLoading, error: todayError, refetch: refetchToday } = useQuery({
    queryKey: QUERY_KEYS.TODAY,
    queryFn: getTodaySummary,
    // 402 = no subscription: polling it would flash the spinner every minute.
    refetchInterval: (q) => (q.state.error as any)?.response?.status === 402 ? false : 60_000,
    notifyOnChangeProps: ["data", "error", "isLoading", "dataUpdatedAt"], // each refetch re-renders: the next meal depends on the clock
    // 402 (no active subscription) isn't transient — retrying it is pure
    // noise. Without this, refetchOnWindowFocus re-fires the query on every
    // focus event, and since it never succeeds for an unsubscribed patient,
    // isLoading never settles either.
    retry: (failureCount, error) => (error as any)?.response?.status !== 402 && failureCount < 1,
  });

  // Audit C-6: streak lives on its own endpoint — it is NOT part of TodaySummary.
  // The old code read today?.streak which was always undefined → always 0.
  const { data: streakData } = useQuery({
    queryKey: QUERY_KEYS.STREAK,
    queryFn: getStreak,
    staleTime: 1000 * 60 * 5,
  });

  const { data: dailyChoices, isLoading: choicesLoading, error: choicesError, refetch: refetchChoices } = useQuery({
    queryKey: QUERY_KEYS.DAILY_CHOICES(localDate()),
    queryFn: () => getDailyChoices(localDate()),
    staleTime: 1000 * 60 * 2,
  });

  React.useEffect(() => { if (today) hydrateSummary(today); }, [today]);

  const { data: plan, isLoading: planLoading, error: planError, refetch: refetchPlan } = useQuery({
    queryKey: QUERY_KEYS.WEEK_PLAN,
    queryFn: getWeeklyPlan,
    staleTime: 1000 * 60 * 10,
    // 404 means "no plan yet", an answer rather than a failure.
    retry: (failureCount, error) => ![402, 404].includes((error as any)?.response?.status) && failureCount < 1,
  });

  const isActiveWithDoctor = profile?.subscription_status === "active" && !!profile?.doctor_id;
  const { data: visitData } = useQuery({
    queryKey: QUERY_KEYS.MY_VISIT,
    queryFn: getMyVisit,
    enabled: isActiveWithDoctor,
    staleTime: 1000 * 60 * 10,
  });

  // ── Mutations ─────────────────────────────────────────────────────────────
  const snackMut = useMutation({
    mutationFn: (cals: number) => logMeal({
      meal_type: "Snack",
      calories: cals,
      protein: 0,
      carbs: 0,
      fat: 0,
      fiber: 0,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QUERY_KEYS.PROGRESS });
      setSnackSheet(false);
      showToast("Snack added", "success");
    },
    onError: () => showToast("Couldn't add the snack. Try again.", "error"),
  });

  // Session 22E (Part 2): beverage picker — DB-linked, logs via the same
  // /progress/log/meal endpoint with food_id set (snack quick-log pattern).
  const { data: beverages = [], isLoading: beveragesLoading } = useQuery({
    queryKey: ["beverages"],
    queryFn: getBeverages,
    enabled: beverageSheet,
    staleTime: 1000 * 60 * 30,
  });

  const beverageMut = useMutation({
    mutationFn: (b: Beverage) => logMeal({
      meal_type: "Snack",   // beverages logged as extras, like snacks
      calories: b.calories,
      protein: b.protein,
      carbs: b.carbs,
      fat: b.fat,
      fiber: b.fiber,
      food_id: b.food_item_id,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QUERY_KEYS.PROGRESS });
      setBeverageSheet(false);
      showToast("Drink added", "success");
    },
    onError: () => showToast("Couldn't add the drink. Try again.", "error"),
  });

  // Same query as PendingVisitSection. The bell shows only what needs an answer from the patient.
  const { data: visits } = useQuery({ queryKey: QUERY_KEYS.PENDING_VISITS, queryFn: getPendingVisits });
  const waiting = !!visits?.length || (isActiveWithDoctor && !!profile?.expiring_soon && !profile.renewal_requested);

  // ── Derived UI values ─────────────────────────────────────────────────────
  const date = localDate();
  const weekPlan = plan as WeekResponseV2 | undefined;
  const todayPlan = weekPlan?.days?.find(d => d.date === date);
  const choiceFor = (meal: MealType) => dailyChoices?.choices.find(c => c.meal_type === meal);
  const mealsChosen = MEALS.filter(m => choiceFor(m.type)).length;

  // A tapped meal stays on top until the clock moves on to the next one.
  const autoMeal = mealForHour(new Date().getHours(), mealsChosen === 3);
  const [tapped, setTapped] = useState<{ during: string; meal: MealType } | null>(null);
  const during = `${date}-${autoMeal}`;
  const meal = tapped?.during === during ? tapped.meal : autoMeal;

  const target = today?.calories.target ?? 0;
  const eaten = today?.calories.consumed ?? 0;
  const left = Math.round(target - eaten);
  const mealKcal = MEALS.map(m => choiceFor(m.type)?.calories ?? 0);
  // The server's total is chosen meals plus logged food, so the rest is extras.
  const extra = Math.max(0, eaten - mealKcal.reduce((a, b) => a + b, 0));
  const kcal: [number, number, number, number] = [mealKcal[0], mealKcal[1], mealKcal[2], extra];

  const snackKcal = parseInt(snackCals, 10) || 0;
  const status = (e: unknown) => (e as any)?.response?.status;

  const scroll = useRef<ScrollView>(null);
  const { width, height } = useWindowDimensions();

  // Never offer a meal before the saved choices are known: confirming again
  // would overwrite one. Same for the plan, or a meal looks like it has no options.
  const noPlanYet = [402, 404].includes(status(planError));
  const missing = !dailyChoices || (!plan && !noPlanYet);
  const loadFailed = (
    <HeroMessage
      title="Your meals didn't load"
      body="Check your internet connection, then try again."
      action="Try again"
      onAction={() => { refetchPlan(); refetchChoices(); }}
    />
  );

  let hero: React.ReactNode;
  if (planLoading || choicesLoading || !profile || (isPending && !reqFetched)) {
    hero = <ActivityIndicator color="#fff" style={{ marginVertical: 48 }} />;
  } else if (dailyChoices && (todayPlan || mealsChosen > 0)) {
    if (!meal) hero = <HeroMessage title="Today's meals are all chosen" body="Tomorrow starts with breakfast at 8:00 AM." />;
    else if (missing && !choiceFor(meal)) hero = loadFailed;
    else hero = <NextMealHero key={`${date}-${meal}`} meal={meal} date={date} combos={todayPlan?.meals[meal]?.combos ?? []} choice={choiceFor(meal)} />;
  } else if (profile.subscription_status !== "active") {
    hero = <DoctorHero requestStatus={reqStatus?.status} hasDoctor={!!profile.doctor_id} />;
  } else if (missing) {
    hero = loadFailed;
  } else if (weekPlan?.approval_status === "pending") {
    hero = <HeroMessage title="Your plan is almost ready" body="Your doctor is checking it. Your meals will show here once it's approved." />;
  } else {
    hero = <HeroMessage title="No plan for today" body="Your meals will show here once your doctor makes a plan." />;
  }

  return (
    <View style={s.root}>
      <ScrollView ref={scroll} showsVerticalScrollIndicator={false} contentContainerStyle={s.scroll}>

        {/* The header renders unconditionally: getTodaySummary answers 402 for
            every patient without a subscription, and gating the header behind it
            hid it, and the product tour that points at it, for new accounts. */}
        <View style={s.top}>
          <CopilotStep text="This is your home — your daily meal plan and progress at a glance." order={1} name="home">
            <CopilotHomeHeader streak={streakData?.streak_days} waiting={waiting} onBellPress={() => router.push("/home/notifications")} />
          </CopilotStep>
          {hero}
        </View>

        {/* Renders nothing unless the doctor flagged a visit. It decides a
            charge, so it comes before everything else. */}
        <View style={{ paddingHorizontal: 20 }}><PendingVisitSection /></View>

        {today && dailyChoices ? (
          <>
            <View
              style={s.day}
              accessible
              accessibilityLabel={`${Math.round(eaten)} of ${Math.round(target)} kilocalories today`}
            >
              <GlassBowl kcal={kcal} target={target} mealsChosen={mealsChosen} width={Math.min(176, width * 0.45)} />
              <View style={{ flex: 1 }}>
                <Text style={s.left}>{Math.abs(left).toLocaleString("en-IN")}</Text>
                <Text style={s.daySub}>kcal {left < 0 ? "over" : "left today"}</Text>
                <Text style={s.daySub}>{Math.round(eaten).toLocaleString("en-IN")} of {Math.round(target).toLocaleString("en-IN")}</Text>
              </View>
            </View>

            {MEALS.map(({ type }) => (
              <MealRow
                key={type}
                meal={type}
                choice={choiceFor(type)}
                canChoose={!!todayPlan?.meals[type]?.combos.length}
                onPress={() => {
                  setTapped({ during, meal: type });
                  scroll.current?.scrollTo({ y: 0, animated: true });
                }}
              />
            ))}
            {extra > 0.5 && (
              <View style={r.row}>
                <View style={[r.key, { backgroundColor: colors.meal.extra, borderColor: colors.meal.extra }]} />
                <Text style={[r.title, { flex: 1 }]}>Snacks and drinks</Text>
                <Text style={r.value}>{Math.round(extra)}</Text>
              </View>
            )}

            {/* Water and Steps tracking deferred — pending native health API integration (HealthKit / Health Connect) */}
            <View style={s.two}>
              <AnimatedPressable style={s.add} onPress={() => { setSnackCals("100"); setSnackSheet(true); }} accessibilityRole="button">
                <Cookie size={20} color={colors.teal[700]} />
                <Text style={s.addText}>Add snack</Text>
              </AnimatedPressable>
              <AnimatedPressable style={s.add} onPress={() => setBeverageSheet(true)} accessibilityRole="button">
                <CupSoda size={20} color={colors.teal[700]} />
                <Text style={s.addText}>Add drink</Text>
              </AnimatedPressable>
            </View>
          </>
        ) : todayLoading || choicesLoading ? (
          <ActivityIndicator size="large" color={colors.teal[700]} style={{ marginVertical: 48 }} />
        ) : status(todayError ?? choicesError) !== 402 && (
          <ErrorState message="Today's calories didn't load." onRetry={() => { refetchToday(); refetchChoices(); }} />
        )}

        <View style={s.more}>
          <PantrySection />
          <ShoppingListSection />
          {visitData?.has_visit && visitData.cycle_start && (
            <NextVisitCard cycleStart={visitData.cycle_start} />
          )}
          {isActiveWithDoctor && (
            <Pressable style={r.row} onPress={() => router.push("/doctor/connection-status")} accessibilityRole="button">
              <Stethoscope size={20} color={colors.teal[700]} />
              <View style={{ flex: 1 }}>
                <Text style={r.title}>Your doctor</Text>
                <Text style={r.sub}>Connected</Text>
              </View>
              <ChevronRight size={18} color={colors.teal.muted} />
            </Pressable>
          )}
        </View>
      </ScrollView>

      {/* ── Snack Sheet ── */}
      <BottomSheet open={snackSheet} onClose={() => setSnackSheet(false)}>
        <View style={{ gap: 16 }}>
          <Text style={sh.title}>Add a snack</Text>
          <View style={sh.inputRow}>
            <TextInput
              style={sh.input}
              keyboardType="number-pad"
              value={snackCals}
              onChangeText={setSnackCals}
              maxLength={4}
              selectTextOnFocus
              accessibilityLabel="Calories"
            />
            <Text style={sh.unit}>kcal</Text>
          </View>
          <View style={sh.chips}>
            {[50, 100, 200, 300].map(v => {
              const on = v === snackKcal;
              return (
                <Pressable key={v} onPress={() => setSnackCals(String(v))} style={[sh.chip, on && sh.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                  <Text style={[sh.chipText, on && { color: "#fff" }]}>{v}</Text>
                </Pressable>
              );
            })}
          </View>
          <AnimatedPressable
            style={[sh.cta, snackKcal === 0 && { opacity: 0.5 }]}
            disabled={snackKcal === 0 || snackMut.isPending}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); snackMut.mutate(snackKcal); }}
            accessibilityRole="button"
          >
            {snackMut.isPending ? <ActivityIndicator color="#fff" /> : <Text style={sh.ctaText}>Add {snackKcal} kcal</Text>}
          </AnimatedPressable>
        </View>
      </BottomSheet>

      {/* ── Drink Sheet ── */}
      <BottomSheet open={beverageSheet} onClose={() => setBeverageSheet(false)} maxHeight={height * 0.65}>
        <Text style={sh.title}>Add a drink</Text>
        {beveragesLoading ? (
          <ActivityIndicator color={colors.teal[700]} style={{ marginVertical: 24 }} />
        ) : beverages.length === 0 ? (
          <Text style={[r.sub, { marginTop: 12 }]}>No drinks to show.</Text>
        ) : beverages.map(b => (
          <Pressable
            key={b.food_item_id}
            style={sh.drink}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); beverageMut.mutate(b); }}
            disabled={beverageMut.isPending}
            accessibilityRole="button"
          >
            <Text style={[r.title, { flex: 1 }]} numberOfLines={1}>{b.recipe_name}</Text>
            <Text style={r.value}>{Math.round(b.calories)}</Text>
          </Pressable>
        ))}
      </BottomSheet>
    </View>
  );
}

const SEMI = "Inter_600SemiBold";
const REG = "Inter_400Regular";
const INK = colors.teal[900];

const s = StyleSheet.create({
  root:       { flex: 1, backgroundColor: "#fff" },
  scroll:     { flexGrow: 1 },
  top:        { backgroundColor: colors.teal[700], paddingBottom: 16, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  header:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 20, paddingRight: 8, paddingTop: 6 },
  date:       { fontSize: 15, fontFamily: SEMI, color: "#fff" },
  streak:     { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 1 },
  streakText: { fontSize: 13, fontFamily: REG, color: colors.teal[300] },
  bell:       { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  badge:      { position: "absolute", top: 12, right: 12, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.warm[400], borderWidth: 1.5, borderColor: colors.teal[700] },
  day:        { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12 },
  left:       { fontSize: 36, lineHeight: 42, letterSpacing: -1.2, fontFamily: SEMI, color: INK, fontVariant: ["tabular-nums"] },
  daySub:     { fontSize: 15, fontFamily: REG, color: colors.teal.muted, marginTop: 4, fontVariant: ["tabular-nums"] },
  two:        { flexDirection: "row", gap: 8, paddingHorizontal: 20, paddingVertical: 14 },
  add:        { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 52, borderRadius: 14, backgroundColor: colors.teal[100] },
  addText:    { fontSize: 15, fontFamily: SEMI, color: colors.teal[700] },
  more:       { flexGrow: 1, backgroundColor: colors.teal[50], paddingTop: 8, paddingBottom: 32, marginTop: 6 },
});

const sh = StyleSheet.create({
  title:    { fontSize: 20, fontFamily: SEMI, color: INK },
  inputRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  input:    { minWidth: 120, fontSize: 36, fontFamily: SEMI, color: INK, textAlign: "center", borderBottomWidth: 2, borderBottomColor: colors.teal[700], paddingVertical: 6 },
  unit:     { fontSize: 15, fontFamily: REG, color: colors.teal.muted },
  chips:    { flexDirection: "row", gap: 8 },
  chip:     { flex: 1, minHeight: 56, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: colors.teal[100] },
  chipOn:   { backgroundColor: colors.teal[700] },
  chipText: { fontSize: 15, fontFamily: SEMI, color: colors.teal[700] },
  cta:      { minHeight: 52, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.teal[700] },
  ctaText:  { fontSize: 15, fontFamily: SEMI, color: "#fff" },
  drink:    { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, borderBottomWidth: 1, borderBottomColor: colors.teal[200] },
});
