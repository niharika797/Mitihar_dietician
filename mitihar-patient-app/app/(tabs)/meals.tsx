import React, { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Sentry from "@sentry/react-native";
import * as Haptics from "expo-haptics";
import { CopilotStep, walkthroughable } from "react-native-copilot";
import { ChevronRight, History } from "../../lib/icons";
import { useAuthStore } from "../../store/useAuthStore";
import { generatePlan, getDailyChoices, getWeeklyPlan } from "../../services/meals";
import { getRequestStatus } from "../../services/profile";
import { ErrorState } from "../../components/shared";
import { MealRow, r } from "../../components/MealRow";
import { DoctorHero, MEALS, MealOptions, type MealType } from "../../components/NextMealHero";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { localDate } from "../../lib/localDate";
import { colors } from "../../constants/theme";
import type { WeekResponseV2 } from "../../types";

// View forwards its ref, which react-native-copilot needs to measure the header.
const CopilotView = walkthroughable(View);

const SAMPLE_DAY: { meal: MealType; dishes: string; kcal: number }[] = [
  { meal: "Breakfast", dishes: "Oats Upma, Moong Dal Cheela", kcal: 395 },
  { meal: "Lunch",     dishes: "Dal Tadka, 2 Rotis, Cucumber Raita", kcal: 520 },
  { meal: "Dinner",    dishes: "Palak Paneer, 1 Roti, Salad", kcal: 410 },
];

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Local noon, so the date never shifts with the timezone.
const toDate = (day: string) => new Date(`${day}T12:00:00`);

/** The 7 days (Mon–Sun) of the week containing `today`. */
function getWeekDays(today: string): string[] {
  const base = toDate(today);
  base.setDate(base.getDate() - ((base.getDay() + 6) % 7)); // back to Monday
  return DAY_LABELS.map((_, i) => {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    return localDate(d);
  });
}

function dayTitle(day: string, today: string): string {
  const diff = Math.round((toDate(day).getTime() - toDate(today).getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return toDate(day).toLocaleDateString("en-IN", { weekday: "long" });
}

function WeekStrip({ days, selected, today, onSelect }: {
  days: string[]; selected: string; today: string; onSelect: (day: string) => void;
}) {
  return (
    <View style={s.strip}>
      {days.map((day, i) => {
        const on = day === selected;
        return (
          <Pressable
            key={day}
            onPress={() => { Haptics.selectionAsync(); onSelect(day); }}
            style={[s.day, on && s.dayOn]}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={toDate(day).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
          >
            <Text style={[s.dayName, on && { color: colors.teal.muted }]}>{DAY_LABELS[i]}</Text>
            <Text style={[s.dayNum, on && { color: colors.teal[900] }]}>{toDate(day).getDate()}</Text>
            <View style={[s.dayDot, day === today && { backgroundColor: on ? colors.teal[700] : colors.teal.lime }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

function Note({ title, body }: { title: string; body: string }) {
  return (
    <View style={s.note}>
      <Text style={r.title}>{title}</Text>
      <Text style={r.sub}>{body}</Text>
    </View>
  );
}

export default function MealsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const profile = useAuthStore(st => st.profile);
  const isSubscribed = profile?.subscription_status === "active";
  const today = localDate();

  const [date, setDate] = useState(today);
  const weekDays = useMemo(() => getWeekDays(today), [today]);
  const isPast = date < today;

  const { data: reqStatus, isFetched: reqFetched } = useQuery({
    queryKey: QUERY_KEYS.REQUEST_STATUS,
    queryFn: getRequestStatus,
    enabled: !!profile && !isSubscribed,
  });

  const { data: dailyChoices, isLoading: choicesLoading, refetch: refetchChoices } = useQuery({
    queryKey: QUERY_KEYS.DAILY_CHOICES(date),
    queryFn: () => getDailyChoices(date),
    staleTime: 1000 * 60 * 2,
    enabled: isSubscribed,
  });

  const { data: plan, status: planStatus, isLoading: planLoading, error: planError, refetch: refetchPlan } = useQuery({
    queryKey: QUERY_KEYS.WEEK_PLAN,
    queryFn: getWeeklyPlan,
    staleTime: 1000 * 60 * 5,
    enabled: isSubscribed,
    // 404 means "no plan yet", an answer rather than a failure.
    retry: (failureCount, error) => (error as any)?.response?.status !== 404 && failureCount < 1,
  });

  // Ask the server to generate only when this week has no stored plan. A 404, an older plan, or a plan
  // still awaiting the doctor (no start date) goes through generate, which reuses a valid stored plan.
  const autoAttempted = React.useRef(false);
  React.useEffect(() => {
    if (!isSubscribed || autoAttempted.current || planStatus === "pending") return;
    autoAttempted.current = true;
    const start = (plan as WeekResponseV2 | undefined)?.week_start;
    if (start) {
      const age = Math.round((toDate(today).getTime() - toDate(start).getTime()) / 86400000);
      if (age >= 0 && age <= 6) return;
    }
    generatePlan()
      .then(() => qc.invalidateQueries({ queryKey: QUERY_KEYS.WEEK_PLAN }))
      .catch((e) => Sentry.captureException(e));
  }, [isSubscribed, planStatus]);

  // Which meal's options are open. Until the patient taps, it is the first one still to choose.
  const [opened, setOpened] = useState<{ date: string; meal: MealType | null } | null>(null);

  const weekPlan = plan as WeekResponseV2 | undefined;
  const dayPlan = weekPlan?.days?.find(d => d.date === date);
  const choiceFor = (meal: MealType) => dailyChoices?.choices.find(c => c.meal_type === meal);
  const combosFor = (meal: MealType) => dayPlan?.meals[meal]?.combos ?? [];
  const chosen = MEALS.filter(m => choiceFor(m.type)).length;
  const firstToChoose = MEALS.find(m => !choiceFor(m.type) && combosFor(m.type).length)?.type ?? null;
  const openMeal = opened?.date === date ? opened.meal : firstToChoose;
  const noPlanYet = (planError as any)?.response?.status === 404;

  let body: React.ReactNode;
  if (choicesLoading || (!isPast && planLoading)) {
    body = <ActivityIndicator size="large" color={colors.teal[700]} style={{ marginVertical: 48 }} />;
  } else if (!dailyChoices || (!isPast && !plan && !noPlanYet)) {
    // Never offer a meal before the saved choices are known: confirming again would overwrite one.
    body = <ErrorState message="Your meals didn't load." onRetry={() => { refetchPlan(); refetchChoices(); }} />;
  } else if (isPast) {
    body = MEALS.map(({ type }) => (
      <MealRow key={type} meal={type} choice={choiceFor(type)} canChoose={false} emptyText="Nothing chosen" />
    ));
  } else if (!dayPlan && chosen === 0) {
    body = weekPlan?.approval_status === "pending"
      ? <Note title="Your plan is almost ready" body="Your doctor is checking it. Your meals will show here once it's approved." />
      : <Note title="No meals planned for this day" body="They'll show here once your doctor adds them." />;
  } else {
    body = MEALS.map(({ type }) => {
      const combos = combosFor(type);
      const open = openMeal === type && combos.length > 0;
      return (
        <View key={`${date}-${type}`}>
          <MealRow
            meal={type}
            choice={choiceFor(type)}
            canChoose={combos.length > 0}
            emptyText={combos.length ? undefined : "No options yet"}
            expanded={open}
            onPress={combos.length ? () => setOpened({ date, meal: open ? null : type }) : undefined}
          />
          {open && (
            <View style={s.options}>
              {/* Done: back to automatic, which opens the next meal still to choose. */}
              <MealOptions meal={type} date={date} combos={combos} choice={choiceFor(type)} onDone={() => setOpened(null)} />
            </View>
          )}
        </View>
      );
    });
  }

  return (
    <ScrollView style={s.root} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
      <View style={s.top}>
        <CopilotStep text="Your weekly meal plan lives here — browse days and confirm your choices." order={2} name="meals">
          <CopilotView style={s.header}>
            <Text style={s.headerText}>Meal plan</Text>
          </CopilotView>
        </CopilotStep>

        {isSubscribed ? (
          <>
            <Text style={s.title} accessibilityRole="header">{dayTitle(date, today)}</Text>
            <Text style={s.sub}>
              {toDate(date).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}
              {dailyChoices && (dayPlan || chosen > 0 || isPast) ? `, ${chosen} of 3 meals chosen` : ""}
            </Text>
            <WeekStrip days={weekDays} selected={date} today={today} onSelect={setDate} />
          </>
        ) : profile && reqFetched ? (
          <DoctorHero requestStatus={reqStatus?.status} hasDoctor={!!profile.doctor_id} />
        ) : (
          <ActivityIndicator color="#fff" style={{ marginVertical: 48 }} />
        )}
      </View>

      {isSubscribed ? (
        <View style={{ paddingTop: 8 }}>{body}</View>
      ) : (
        <View style={{ paddingTop: 20 }}>
          <Text style={s.sample}>A sample day</Text>
          {SAMPLE_DAY.map(({ meal, dishes, kcal }) => (
            <View key={meal} style={r.row}>
              <View style={[r.key, { backgroundColor: colors.meal[meal], borderColor: colors.meal[meal] }]} />
              <View style={{ flex: 1 }}>
                <Text style={r.title}>{meal}</Text>
                <Text style={r.sub}>{dishes}</Text>
              </View>
              <Text style={r.value}>{kcal}</Text>
            </View>
          ))}
        </View>
      )}

      {isSubscribed && (
        <View style={s.more}>
          <Pressable style={r.row} onPress={() => router.push("/meals/plan-history")} accessibilityRole="button">
            <History size={20} color={colors.teal[700]} />
            <Text style={[r.title, { flex: 1 }]}>Past plans</Text>
            <ChevronRight size={18} color={colors.teal.muted} />
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root:       { flex: 1, backgroundColor: "#fff" },
  scroll:     { flexGrow: 1 },
  top:        { backgroundColor: colors.teal[700], paddingBottom: 16, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  header:     { minHeight: 48, justifyContent: "center", paddingHorizontal: 20, marginTop: 6 },
  headerText: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
  title:      { fontSize: 34, lineHeight: 39, letterSpacing: -1, fontFamily: "Inter_600SemiBold", color: "#fff", paddingHorizontal: 20, paddingTop: 6 },
  sub:        { fontSize: 15, lineHeight: 21, fontFamily: "Inter_400Regular", color: colors.teal[300], paddingHorizontal: 20, paddingTop: 6, paddingBottom: 14 },
  strip:      { flexDirection: "row", gap: 4, paddingHorizontal: 12 },
  day:        { flex: 1, alignItems: "center", minHeight: 64, paddingVertical: 8, borderRadius: 14, backgroundColor: colors.teal[600] },
  dayOn:      { backgroundColor: "#fff" },
  dayName:    { fontSize: 12, fontFamily: "Inter_400Regular", color: colors.teal[300] },
  dayNum:     { fontSize: 17, fontFamily: "Inter_600SemiBold", color: "#fff", fontVariant: ["tabular-nums"] },
  dayDot:     { width: 5, height: 5, borderRadius: 3, marginTop: 3 },
  options:    { paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: colors.teal[200] },
  note:       { paddingHorizontal: 20, paddingVertical: 24 },
  sample:     { fontSize: 20, fontFamily: "Inter_600SemiBold", color: colors.teal[900], paddingHorizontal: 20, paddingBottom: 6 },
  more:       { flexGrow: 1, backgroundColor: colors.teal[50], paddingTop: 8, paddingBottom: 32, marginTop: 20 },
});
