// The shopping list's row on Home. The list itself is app/home/shopping-list.tsx.
import React from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, ShoppingBasket } from "../lib/icons";
import { QUERY_KEYS } from "../lib/queryKeys";
import { getShoppingList } from "../services/meals";
import { colors } from "../constants/theme";
import { r } from "./MealRow";

export default function ShoppingListSection() {
  const router = useRouter();
  const { data: list } = useQuery({ queryKey: QUERY_KEYS.SHOPPING_LIST, queryFn: getShoppingList });
  const items = Object.values(list ?? {}).flat();
  const left = items.filter(i => !i.at_home).length;

  return (
    <Pressable style={r.row} onPress={() => router.push("/home/shopping-list" as any)} accessibilityRole="button">
      <ShoppingBasket size={20} color={colors.teal[700]} />
      <View style={{ flex: 1 }}>
        <Text style={r.title}>Shopping list</Text>
        <Text style={r.sub}>
          {!items.length ? "What to buy for your meals"
            : left ? `${left} to buy, ${items.length - left} at home`
            : "You have everything"}
        </Text>
      </View>
      <ChevronRight size={18} color={colors.teal.muted} />
    </Pressable>
  );
}
