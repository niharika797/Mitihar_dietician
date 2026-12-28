// One meal in a day: colour square, dishes, calories. Used by Home and Meals.
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors } from "../constants/theme";
import { MEALS, choiceDishes, type Choice, type MealType } from "./NextMealHero";

interface MealRowProps {
  meal: MealType;
  choice?: Choice;
  canChoose: boolean;
  /** Shown instead of the time when nothing was chosen, for past days. */
  emptyText?: string;
  expanded?: boolean;
  onPress?: () => void;
}

export function MealRow({ meal, choice, canChoose, emptyText, expanded, onPress }: MealRowProps) {
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      disabled={!onPress || (!choice && !canChoose)}
      onPress={onPress}
      android_ripple={{ color: colors.teal[200] }}
      style={[r.row, expanded && { borderBottomWidth: 0 }]}
    >
      <View style={[r.key, choice && { backgroundColor: colors.meal[meal], borderColor: colors.meal[meal] }]} />
      <View style={{ flex: 1 }}>
        <Text style={r.title}>{meal}</Text>
        <Text style={r.sub} numberOfLines={1}>
          {choice
            ? choiceDishes(choice).map(d => d.recipe_name).join(", ")
            : emptyText ?? MEALS.find(m => m.type === meal)!.time}
        </Text>
      </View>
      {choice
        ? <Text style={r.value}>{Math.round(choice.calories)}</Text>
        : canChoose && !expanded && <Text style={r.action}>Choose</Text>}
    </Pressable>
  );
}

/** Row styles shared by every flat list on Home and Meals. */
export const r = StyleSheet.create({
  row:    { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 62, paddingHorizontal: 20, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.teal[200] },
  key:    { width: 12, height: 12, borderRadius: 4, marginHorizontal: 4, borderWidth: 2, borderColor: "#7D9496" },
  title:  { fontSize: 15, fontFamily: "Inter_600SemiBold", color: colors.teal[900] },
  sub:    { fontSize: 13, fontFamily: "Inter_400Regular", color: colors.teal.muted, marginTop: 1 },
  value:  { fontSize: 15, fontFamily: "Inter_600SemiBold", color: colors.teal[900], fontVariant: ["tabular-nums"] },
  action: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: colors.teal[700] },
});
