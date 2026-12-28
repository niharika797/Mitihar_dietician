// Choosing a meal: the options list, and the teal top of Home that shows the next meal.
import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { colors } from "../constants/theme";
import { getApiError } from "../lib/getApiError";
import { QUERY_KEYS } from "../lib/queryKeys";
import { confirmMealChoice, getDailyChoices, type DailyChoicesResponse } from "../services/meals";
import { getTodaySummary } from "../services/progress";
import type { WeeklyComboV2 } from "../types";
import { AnimatedPressable, useToast } from "./shared";

export type MealType = "Breakfast" | "Lunch" | "Dinner";
export const MEALS: { type: MealType; time: string; until: number }[] = [
  { type: "Breakfast", time: "8:00 AM", until: 11 },
  { type: "Lunch",     time: "1:00 PM", until: 16 },
  { type: "Dinner",    time: "8:00 PM", until: 22 },
];

/** The meal to show at this hour. After dinner time, null once every meal is chosen. */
export function mealForHour(hour: number, allChosen: boolean): MealType | null {
  const next = MEALS.find(m => hour < m.until);
  return next?.type ?? (allChosen ? null : "Dinner");
}

export const names = (dishes: { recipe_name: string }[]) => {
  const [main, ...sides] = dishes.map(d => d.recipe_name);
  return { main: main ?? "Your meal", sides: sides.join(", ") };
};

export type Choice = DailyChoicesResponse["choices"][number];

/** A choice's dishes, main dish first: the server returns them in no fixed order. */
export const choiceDishes = (c: Choice): { recipe_name: string }[] =>
  c.dishes.length
    ? [...c.dishes].sort((a, b) => +(b.food_item_id === c.food_item_id) - +(a.food_item_id === c.food_item_id))
    : [c];

/** What the pantry covers, e.g. "You have 3 of 7. Need Curd, Rice". Empty when it says nothing useful. */
export function pantryText(c: WeeklyComboV2): string {
  if (!c.required_count) return "";
  if (c.cookable) return "You have everything for this";
  if (!c.have_count) return "";
  const need = c.missing_ingredients ?? [];
  // The server lists at most five missing names, so count from the totals.
  const more = c.required_count - c.have_count - Math.min(2, need.length);
  return `You have ${c.have_count} of ${c.required_count}.`
    + (need.length ? ` Need ${need.slice(0, 2).join(", ")}${more > 0 ? ` and ${more} more` : ""}` : "");
}

export type BowlSize = "small" | "medium" | "large";

/**
 * Saves a meal choice and refreshes everything it changes. Close or leave the screen in mutate's
 * own onSuccess: that one is skipped if the patient has already left.
 */
export function useConfirmMeal(meal: string, date: string) {
  const qc = useQueryClient();
  const { showToast } = useToast();
  return useMutation({
    mutationFn: async ({ combo, bowlSize = "medium" }: { combo: WeeklyComboV2; bowlSize?: BowlSize }) => {
      await confirmMealChoice({
        food_item_ids: combo.dishes.map(d => d.food_item_id),
        date,
        meal_type: meal,
        weekly_combo_id: combo.combo_id,
        bowl_size: bowlSize,
      });
      // Fetch both before showing either: extras are the total minus the
      // choices, so updating one alone would make the bowl jump.
      try {
        const [choices, today] = await Promise.all([getDailyChoices(date), getTodaySummary()]);
        qc.setQueryData(QUERY_KEYS.DAILY_CHOICES(date), choices);
        qc.setQueryData(QUERY_KEYS.TODAY, today);
      } catch {
        // The choice is saved; only the refresh failed.
        qc.invalidateQueries({ queryKey: QUERY_KEYS.DAILY_CHOICES(date) });
        qc.invalidateQueries({ queryKey: QUERY_KEYS.TODAY });
      }
    },
    onSuccess: () => {
      // Choosing takes the ingredients out of the pantry.
      qc.invalidateQueries({ queryKey: QUERY_KEYS.WEEK_PLAN });
      qc.invalidateQueries({ queryKey: ["meal-plan", "pantry"] });
      qc.invalidateQueries({ queryKey: QUERY_KEYS.SHOPPING_LIST });
    },
    onError: (err) => showToast(getApiError(err), "error"),
  });
}

interface MealOptionsProps {
  meal: MealType;
  date: string;
  combos: WeeklyComboV2[];
  choice?: Choice;
  /** On Home's teal area. Otherwise on white, with room for what the pantry covers. */
  dark?: boolean;
  /** Saved, or kept as it was. */
  onDone: () => void;
}

// Mount with key={`${date}-${meal}`}: a different meal starts from a clean state.
export function MealOptions({ meal, date, combos, choice, dark, onDone }: MealOptionsProps) {
  const router = useRouter();
  const [pickedId, setPickedId] = useState<number | null>(null);

  const time = MEALS.find(m => m.type === meal)!.time;
  const picked = combos.find(c => c.combo_id === (pickedId ?? choice?.weekly_combo_id)) ?? combos[0];

  const confirm = useConfirmMeal(meal, date);

  if (!picked) return null;

  const keep = () => { setPickedId(null); onDone(); };
  const isCurrent = !!choice && picked.combo_id === choice.weekly_combo_id;

  return (
    <View>
      <Text style={dark ? hero.sub : light.sub}>{dark ? `${time}, about` : "About"} {Math.round(picked.total_calories)} kcal</Text>
      <View accessibilityRole="radiogroup" style={{ gap: 6, marginHorizontal: 12 }}>
        {combos.map(c => {
          const on = c.combo_id === picked.combo_id;
          const { main, sides } = names(c.dishes);
          const pantry = dark ? "" : pantryText(c);
          const sideStyle = [hero.optionSide, (on === !!dark) && { color: colors.teal.muted }];
          return (
            <Pressable
              key={c.combo_id}
              onPress={() => { Haptics.selectionAsync(); setPickedId(c.combo_id); }}
              disabled={confirm.isPending}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              style={[hero.option, dark ? on && hero.optionOn : on ? light.optionOn : light.option]}
            >
              <View style={[hero.dot, dark ? on && hero.dotOn : on ? light.dotOn : light.dot]} />
              <View style={{ flex: 1 }}>
                <Text style={[hero.optionName, on === !!dark && { color: colors.teal[900] }]}>{main}</Text>
                {!!sides && <Text style={sideStyle}>with {sides}</Text>}
                {!!pantry && <Text style={sideStyle}>{pantry}</Text>}
              </View>
              {c.contains_doctor_pick
                ? <Text style={sideStyle}>Doctor's pick</Text>
                : c.is_usual && <Text style={sideStyle}>Your usual</Text>}
            </Pressable>
          );
        })}
      </View>
      <AnimatedPressable
        style={[hero.cta, !dark && light.cta]}
        disabled={confirm.isPending}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          if (isCurrent) keep();
          else confirm.mutate({ combo: picked }, { onSuccess: keep });
        }}
        accessibilityRole="button"
      >
        {confirm.isPending
          ? <ActivityIndicator color={dark ? colors.teal[900] : "#fff"} />
          : <Text style={[hero.ctaText, !dark && { color: "#fff" }]} numberOfLines={1}>{isCurrent ? "Keep" : "Choose"} {names(picked.dishes).main}</Text>}
      </AnimatedPressable>
      <View style={hero.links}>
        {/* The details screen only saves a first choice, so offer it only then. */}
        {isCurrent ? null : choice ? (
          <Pressable style={hero.link} onPress={keep} accessibilityRole="button">
            <Text style={[hero.linkText, !dark && { color: colors.teal[700] }]}>Keep {names(choiceDishes(choice)).main}</Text>
          </Pressable>
        ) : (
          <Pressable
            style={hero.link}
            onPress={() => router.push({
              pathname: "/meals/combo-detail" as any,
              params: { combo: JSON.stringify(picked), date, mealType: meal },
            })}
            accessibilityRole="button"
          >
            <Text style={[hero.linkText, !dark && { color: colors.teal[700] }]}>Ingredients and serving size</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** Home's teal area: the chosen meal, or the question and its options. Mount with the same key. */
export function NextMealHero({ meal, date, combos, choice }: Pick<MealOptionsProps, "meal" | "date" | "combos" | "choice">) {
  const [changing, setChanging] = useState(false);
  const time = MEALS.find(m => m.type === meal)!.time;

  if (choice && !changing) {
    const { main, sides } = names(choiceDishes(choice));
    return (
      <View>
        <Text style={hero.title} accessibilityRole="header">{main}</Text>
        <Text style={hero.sub}>{meal} at {time}{sides ? `, with ${sides}` : ""}</Text>
        {combos.length > 0 && (
          <AnimatedPressable style={hero.outline} onPress={() => setChanging(true)} accessibilityRole="button">
            <Text style={hero.outlineText}>Change {meal.toLowerCase()}</Text>
          </AnimatedPressable>
        )}
      </View>
    );
  }

  if (!combos.length) return <HeroMessage title={`No ${meal.toLowerCase()} planned`} body="Your doctor hasn't added options for this meal." />;

  return (
    <View>
      <Text style={hero.title} accessibilityRole="header">What's for {meal.toLowerCase()}?</Text>
      <MealOptions meal={meal} date={date} combos={combos} choice={choice} dark onDone={() => setChanging(false)} />
    </View>
  );
}

/** For a patient without an active subscription: what to do next. */
export function DoctorHero({ requestStatus, hasDoctor }: { requestStatus?: string; hasDoctor: boolean }) {
  const router = useRouter();
  const toStatus = () => router.push("/doctor/connection-status");
  if (requestStatus === "pending") {
    return <HeroMessage title="Waiting for your doctor" body="They'll accept your request soon. We'll let you know." action="View request" onAction={toStatus} />;
  }
  if (requestStatus === "accepted" || hasDoctor) {
    return <HeroMessage title="Your plan isn't active" body="See what's needed to get your meals back." action="View status" onAction={toStatus} />;
  }
  return <HeroMessage title="Start with a doctor" body="A certified dietician makes a meal plan just for you." action="Find a doctor" onAction={() => router.push("/doctor/find-doctor")} />;
}

/** Same teal area when there is no meal to show: no doctor, waiting, or done for the day. */
export function HeroMessage({ title, body, action, onAction }: {
  title: string; body: string; action?: string; onAction?: () => void;
}) {
  return (
    <View>
      <Text style={hero.title} accessibilityRole="header">{title}</Text>
      <Text style={hero.sub}>{body}</Text>
      {action && (
        <AnimatedPressable style={hero.cta} onPress={onAction} accessibilityRole="button">
          <Text style={hero.ctaText}>{action}</Text>
        </AnimatedPressable>
      )}
    </View>
  );
}

const hero = StyleSheet.create({
  title:      { fontSize: 34, lineHeight: 39, letterSpacing: -1, fontFamily: "Inter_600SemiBold", color: "#fff", paddingHorizontal: 20, paddingTop: 14 },
  sub:        { fontSize: 15, lineHeight: 21, fontFamily: "Inter_400Regular", color: colors.teal[300], paddingHorizontal: 20, paddingTop: 6, paddingBottom: 12 },
  option:     { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, backgroundColor: colors.teal[600] },
  optionOn:   { backgroundColor: "#fff" },
  optionName: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
  optionSide: { fontSize: 13, fontFamily: "Inter_400Regular", color: colors.teal[300] },
  dot:        { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: "#A9CBC8" },
  dotOn:      { borderWidth: 7, borderColor: colors.teal[700] },
  cta:        { minHeight: 52, marginHorizontal: 12, marginTop: 10, paddingHorizontal: 16, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.teal.lime },
  ctaText:    { fontSize: 15, fontFamily: "Inter_600SemiBold", color: colors.teal[900] },
  outline:    { alignSelf: "flex-start", minHeight: 48, marginHorizontal: 20, paddingHorizontal: 18, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[400], justifyContent: "center" },
  outlineText:{ fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
  links:      { alignItems: "center" },
  link:       { minHeight: 48, paddingHorizontal: 16, justifyContent: "center" },
  linkText:   { fontSize: 14, fontFamily: "Inter_600SemiBold", color: colors.teal[300] },
});

// The options on white: the picked one is teal, the rest are pale.
const light = StyleSheet.create({
  sub:    { fontSize: 13, fontFamily: "Inter_400Regular", color: colors.teal.muted, paddingHorizontal: 20, paddingBottom: 10 },
  option: { backgroundColor: colors.teal[100] },
  optionOn: { backgroundColor: colors.teal[600] },
  dot:    { borderColor: colors.teal[400] },
  dotOn:  { borderWidth: 7, borderColor: "#fff" },
  cta:    { backgroundColor: colors.teal[700] },
});
