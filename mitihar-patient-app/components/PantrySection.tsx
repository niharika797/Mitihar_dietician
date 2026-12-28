// The pantry's row on Home. The pantry itself is app/home/pantry.tsx.
import React from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Refrigerator } from "../lib/icons";
import { QUERY_KEYS } from "../lib/queryKeys";
import { getPantry } from "../services/meals";
import { colors } from "../constants/theme";
import { r } from "./MealRow";

export default function PantrySection() {
  const router = useRouter();
  const { data: pantry } = useQuery({ queryKey: QUERY_KEYS.PANTRY(), queryFn: () => getPantry() });

  return (
    <Pressable style={r.row} onPress={() => router.push("/home/pantry" as any)} accessibilityRole="button">
      <Refrigerator size={20} color={colors.teal[700]} />
      <View style={{ flex: 1 }}>
        <Text style={r.title}>My pantry</Text>
        <Text style={r.sub}>
          {pantry?.have_count ? `${pantry.have_count} at home` : "Tell us what you have at home"}
        </Text>
      </View>
      <ChevronRight size={18} color={colors.teal.muted} />
    </Pressable>
  );
}
