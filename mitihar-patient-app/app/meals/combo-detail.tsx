import React, { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { ChevronDown } from "../../lib/icons";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { getComboDetails, getDailyChoices } from "../../services/meals";
import { AnimatedPressable, ErrorState } from "../../components/shared";
import { r } from "../../components/MealRow";
import { names, useConfirmMeal, type BowlSize } from "../../components/NextMealHero";
import { BackHeader, t } from "../../components/TealTop";
import { colors } from "../../constants/theme";
import type { WeeklyComboV2 } from "../../types";

// Must match BOWL_FACTORS in the server's meal_plan.py.
const SIZES: { size: BowlSize; label: string; factor: number }[] = [
  { size: "small",  label: "Small",  factor: 0.75 },
  { size: "medium", label: "Medium", factor: 1 },
  { size: "large",  label: "Large",  factor: 1.25 },
];

const SLOT_LABELS: Record<string, string> = {
  main_dish:     "Main dish",
  grain:         "Grain",
  dal_protein:   "Dal and protein",
  sabzi:         "Vegetable",
  accompaniment: "Side",
  beverage:      "Drink",
  snack_item:    "Snack",
};

function gramsToLabel(g: number): string {
  if (g <= 2)   return "a pinch";
  if (g <= 10)  return "1 tsp";
  if (g <= 25)  return "1 tbsp";
  if (g <= 60)  return "a small amount";
  if (g <= 130) return "a medium amount";
  if (g <= 220) return "a large amount";
  return "a generous amount";
}

function parseCombo(json?: string): WeeklyComboV2 | null {
  try {
    const combo = JSON.parse(json ?? "");
    return combo?.combo_id && Array.isArray(combo.dishes) && Array.isArray(combo.pinned_dish_ids) ? combo : null;
  } catch {
    return null;
  }
}

export default function ComboDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ combo: string; date: string; mealType: string }>();
  const combo = parseCombo(params.combo);
  if (combo && params.date && params.mealType) return <ComboDetail combo={combo} date={params.date} mealType={params.mealType} />;
  return (
    <View style={t.root}>
      <BackHeader label="Meal" />
      <ErrorState message="This meal can't be opened. Choose it from your plan again." onRetry={() => router.replace("/(tabs)/meals")} />
    </View>
  );
}

function ComboDetail({ combo, date, mealType }: { combo: WeeklyComboV2; date: string; mealType: string }) {
  const router = useRouter();
  const [pickedSize, setSize] = useState<BowlSize | null>(null);
  const [openDish, setOpenDish] = useState<number | null>(null);

  const { data: dailyChoices, isFetching: choicesFetching, refetch: refetchChoices } = useQuery({
    queryKey: QUERY_KEYS.DAILY_CHOICES(date),
    queryFn: () => getDailyChoices(date),
    staleTime: 1000 * 60 * 2,
  });
  const chosen = dailyChoices?.choices.find(c => c.meal_type === mealType);
  const isCurrent = chosen?.weekly_combo_id === combo.combo_id;
  const size = pickedSize ?? chosen?.bowl_size ?? "medium";
  const factor = SIZES.find(x => x.size === size)!.factor;

  const { data: detail, isFetching: detailFetching, refetch: refetchDetail } = useQuery({
    queryKey: ["combo-detail", combo.combo_id],
    queryFn: () => getComboDetails(combo.combo_id),
    staleTime: 1000 * 60 * 10,
  });
  const detailFor = (id: number) => detail?.dishes.find(d => d.food_item_id === id);
  const hasIngredients = combo.dishes.some(d => detailFor(d.food_item_id)?.ingredients.length);

  const confirm = useConfirmMeal(mealType, date);
  const { main, sides } = names(combo.dishes);

  return (
    <View style={t.root}>
      <BackHeader label={mealType} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
        <View style={t.top}>
          <Text style={t.title} accessibilityRole="header">{main}</Text>
          {!!sides && <Text style={t.sub}>with {sides}</Text>}
          {combo.contains_doctor_pick && <Text style={[t.sub, { color: colors.teal.lime }]}>Doctor's pick</Text>}

          <View style={s.sizes} accessibilityRole="radiogroup" accessibilityLabel="Serving size">
            {SIZES.map(x => {
              const on = x.size === size;
              return (
                <Pressable
                  key={x.size}
                  onPress={() => { Haptics.selectionAsync(); setSize(x.size); }}
                  disabled={confirm.isPending}
                  style={[s.size, on && { backgroundColor: "#fff" }]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                >
                  <Text style={[s.sizeName, on && { color: colors.teal[900] }]}>{x.label}</Text>
                  <Text style={[s.sizeKcal, on && { color: colors.teal.muted }]}>
                    {Math.round(combo.total_calories * x.factor)} kcal
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ paddingTop: 8 }}>
          {combo.dishes.map(dish => {
            const d = detailFor(dish.food_item_id);
            const ingredients = d?.ingredients ?? [];
            const open = openDish === dish.food_item_id && ingredients.length > 0;
            const pinned = combo.pinned_dish_ids.includes(dish.food_item_id);
            return (
              <View key={dish.food_item_id}>
                <Pressable
                  style={[r.row, open && { borderBottomWidth: 0 }]}
                  disabled={!ingredients.length}
                  onPress={() => setOpenDish(open ? null : dish.food_item_id)}
                  android_ripple={{ color: colors.teal[200] }}
                  accessibilityRole={ingredients.length ? "button" : undefined}
                  accessibilityState={ingredients.length ? { expanded: open } : undefined}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={r.title}>{dish.recipe_name}</Text>
                    <Text style={r.sub}>
                      {SLOT_LABELS[dish.slot_type] ?? "Dish"}{pinned ? ", doctor's pick" : ""}
                    </Text>
                    {d && (
                      <Text style={r.sub}>
                        Protein {Math.round(d.protein * factor)} g, carbs {Math.round(d.carbs * factor)} g, fat {Math.round(d.fat * factor)} g
                      </Text>
                    )}
                  </View>
                  <Text style={r.value}>{Math.round(dish.calories * factor)}</Text>
                  {ingredients.length > 0 && (
                    <View style={open && { transform: [{ rotate: "180deg" }] }}>
                      <ChevronDown size={18} color={colors.teal.muted} />
                    </View>
                  )}
                </Pressable>
                {open && (
                  <View style={s.ingredients}>
                    {ingredients.map((ing, i) => (
                      <View key={`${ing.name}-${i}`} style={s.ingredient}>
                        <Text style={[s.ingredientText, { flex: 1 }]}>{ing.name}</Text>
                        <Text style={[s.ingredientText, { color: colors.teal.muted }]}>{gramsToLabel(ing.amount_g)}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          })}

          {detailFetching && !detail ? (
            <ActivityIndicator color={colors.teal[700]} style={{ marginVertical: 24 }} />
          ) : !detail ? (
            <Pressable style={s.note} onPress={() => refetchDetail()} accessibilityRole="button">
              <Text style={r.sub}>The ingredients didn't load.</Text>
              <Text style={r.action}>Try again</Text>
            </Pressable>
          ) : !hasIngredients && (
            <View style={s.note}><Text style={r.sub}>No ingredients listed for this meal yet.</Text></View>
          )}
        </View>
      </ScrollView>

      <View style={s.footer}>
        {/* Never save before the day's choices are known: it would overwrite one. */}
        {!dailyChoices ? (
          <AnimatedPressable style={s.cta} disabled={choicesFetching} onPress={() => refetchChoices()} accessibilityRole="button">
            {choicesFetching ? <ActivityIndicator color="#fff" /> : <Text style={s.ctaText}>Couldn't check your meals. Try again</Text>}
          </AnimatedPressable>
        ) : isCurrent && size === (chosen?.bowl_size ?? "medium") && !confirm.isPending && !confirm.isSuccess ? (
          <Text style={s.chosen}>This is your {mealType.toLowerCase()}. Pick another size to change it.</Text>
        ) : (
          <AnimatedPressable
            style={s.cta}
            disabled={confirm.isPending || confirm.isSuccess}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              confirm.mutate({ combo, bowlSize: size }, { onSuccess: () => router.back() });
            }}
            accessibilityRole="button"
          >
            {confirm.isPending
              ? <ActivityIndicator color="#fff" />
              : <Text style={s.ctaText} numberOfLines={1}>{isCurrent ? "Change to" : "Choose"} {size} {main}</Text>}
          </AnimatedPressable>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  sizes:      { flexDirection: "row", gap: 6, paddingHorizontal: 12, paddingTop: 18 },
  size:       { flex: 1, minHeight: 60, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: colors.teal[600] },
  sizeName:   { fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
  sizeKcal:   { fontSize: 13, fontFamily: "Inter_400Regular", color: colors.teal[300], marginTop: 1, fontVariant: ["tabular-nums"] },
  ingredients:    { paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.teal[200] },
  ingredient:     { flexDirection: "row", gap: 12, paddingVertical: 5 },
  ingredientText: { fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal[900] },
  note:       { minHeight: 48, justifyContent: "center", gap: 4, paddingHorizontal: 20, paddingVertical: 16 },
  footer:     { paddingHorizontal: 12, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.teal[200] },
  cta:        { minHeight: 52, paddingHorizontal: 16, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.teal[700] },
  ctaText:    { fontSize: 15, fontFamily: "Inter_600SemiBold", color: "#fff" },
  chosen:     { fontSize: 14, fontFamily: "Inter_400Regular", color: colors.teal.muted, textAlign: "center", paddingVertical: 14 },
});
