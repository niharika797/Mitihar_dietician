import React, { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, SectionList, StyleSheet, Text, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { Check, ChevronDown, ChevronUp } from "../../lib/icons";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { getShoppingList, toggleShoppingItem } from "../../services/meals";
import { ErrorState, useToast } from "../../components/shared";
import { Filters, SearchBar } from "../../components/ListTools";
import { BackHeader, t } from "../../components/TealTop";
import { r } from "../../components/MealRow";
import { colors } from "../../constants/theme";
import type { ShoppingItem, ShoppingListResponse } from "../../types";

// The way around a shop: fresh food, dry shelves, then cold food last so it stays cold.
const AISLES = ["Vegetables", "Fruits", "Grains & Pulses", "Spices & Condiments", "Other", "Dairy", "Proteins"];
const aisle = (category: string) => { const i = AISLES.indexOf(category); return i < 0 ? AISLES.length : i; };

const amount = ({ quantity, unit }: ShoppingItem) =>
  unit === "g" && quantity >= 1000 ? `${+(quantity / 1000).toFixed(2)} kg`
  : quantity > 0 ? `${quantity} ${unit}`
  : `under 1 ${unit}`;

const TOGGLE = ["shopping-toggle"];

export default function ShoppingListScreen() {
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [gotOpen, setGotOpen] = useState(false);

  const { data: list, isLoading, error, refetch } = useQuery({
    queryKey: QUERY_KEYS.SHOPPING_LIST,
    queryFn: getShoppingList,
  });

  // Changes this one item only, so quick ticks on others are never undone.
  const mark = (name: string, at_home: boolean) =>
    qc.setQueryData<ShoppingListResponse>(QUERY_KEYS.SHOPPING_LIST, old => old && Object.fromEntries(
      Object.entries(old).map(([cat, items]) => [cat, items.map(i => i.ingredient === name ? { ...i, at_home } : i)])));

  const toggle = useMutation({
    mutationKey: TOGGLE,
    scope: { id: "pantry" }, // one at a time, so ticking and unticking arrive in order
    mutationFn: ({ name, at_home }: { name: string; at_home: boolean }) => toggleShoppingItem(name, at_home),
    onMutate: async ({ name, at_home }) => {
      await qc.cancelQueries({ queryKey: QUERY_KEYS.SHOPPING_LIST });
      mark(name, at_home);
    },
    onError: (_, { name, at_home }) => {
      mark(name, !at_home);
      showToast(`${name} wasn't saved. Try again.`, "error");
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: TOGGLE }) > 1) return; // the last one refreshes for all
      qc.invalidateQueries({ queryKey: QUERY_KEYS.SHOPPING_LIST });
      // Ticking writes to the pantry, which also ranks the meal options.
      qc.invalidateQueries({ queryKey: ["meal-plan", "pantry"] });
      qc.invalidateQueries({ queryKey: QUERY_KEYS.WEEK_PLAN });
    },
  });

  const categories = Object.keys(list ?? {}).sort((a, b) => aisle(a) - aisle(b));
  const all = categories.flatMap(c => list![c]);
  const leftIn = (c: string) => list![c].filter(i => !i.at_home).length;
  const left = all.filter(i => !i.at_home).length;

  const query = search.trim().toLowerCase();
  // A category the refreshed list no longer has falls back to everything.
  const active = query || !categories.includes(filter) ? "all" : filter;
  const shown = (active === "all" ? categories : [active]).map(c => ({
    title: c,
    data: list![c]
      .filter(i => i.ingredient.toLowerCase().includes(query))
      .sort((a, b) => a.ingredient.localeCompare(b.ingredient)),
  }));
  const got = shown.flatMap(x => x.data.filter(i => i.at_home));
  const open = gotOpen || !!query;
  const sections = [
    ...shown.map(x => ({ ...x, data: x.data.filter(i => !i.at_home), got: false })).filter(x => x.data.length),
    ...(got.length ? [{ title: "Got it", data: open ? got : [], got: true }] : []),
  ];

  const noPlan = [402, 404].includes((error as any)?.response?.status);
  let body: React.ReactNode;
  if (isLoading) {
    body = <ActivityIndicator size="large" color={colors.teal[700]} style={{ marginVertical: 48 }} />;
  } else if (!list && !noPlan) {
    body = <ErrorState message="Your shopping list didn't load." onRetry={() => refetch()} />;
  } else if (!all.length) {
    body = (
      <View style={s.message}>
        <Text style={r.title}>{noPlan ? "No meal plan yet" : "Nothing to buy"}</Text>
        <Text style={r.sub}>
          {noPlan ? "Your list shows here once your doctor makes a meal plan." : "Your list fills up from the meals planned from today on."}
        </Text>
      </View>
    );
  } else {
    body = (
      <SectionList
        sections={sections}
        keyExtractor={i => i.ingredient}
        stickySectionHeadersEnabled
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: 32 }}
        ListHeaderComponent={query ? null : (
          <View style={t.top}>
            <Text style={t.title} accessibilityRole="header">{left ? `${left} to buy` : "You have everything"}</Text>
            <Text style={t.sub}>{all.length - left} of {all.length} at home</Text>
            <View style={s.bar}><View style={[s.barFill, { width: `${((all.length - left) / all.length) * 100}%` }]} /></View>
          </View>
        )}
        ListEmptyComponent={<Text style={[t.note, s.none]}>Nothing on your list matches "{search.trim()}".</Text>}
        renderSectionHeader={({ section }) => section.got ? (
          <Pressable
            style={s.got}
            onPress={() => setGotOpen(o => !o)}
            disabled={!!query}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
          >
            <Text style={[r.title, { flex: 1 }]}>Got it</Text>
            <Text style={r.sub}>{got.length}</Text>
            {open ? <ChevronUp size={18} color={colors.teal.muted} /> : <ChevronDown size={18} color={colors.teal.muted} />}
          </Pressable>
        ) : (
          <View style={s.category}>
            <Text style={[r.title, { flex: 1 }]} accessibilityRole="header">{section.title}</Text>
            <Text style={r.sub}>{section.data.length}</Text>
          </View>
        )}
        renderItem={({ item }) => (
          <Pressable
            style={r.row}
            android_ripple={{ color: colors.teal[200] }}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              toggle.mutate({ name: item.ingredient, at_home: !item.at_home });
            }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: item.at_home }}
            accessibilityLabel={`${item.ingredient}, ${amount(item)}`}
          >
            <View style={[s.box, item.at_home && s.boxOn]}>
              {item.at_home && <Check size={16} color="#fff" strokeWidth={3} />}
            </View>
            <Text style={[s.name, item.at_home && { color: colors.teal.muted }]}>{item.ingredient}</Text>
            <Text style={r.sub}>{amount(item)}</Text>
          </Pressable>
        )}
      />
    );
  }

  return (
    <KeyboardAvoidingView style={t.root} behavior="padding">
      <BackHeader label="Shopping list" />
      {all.length > 0 && (
        <View style={s.tools}>
          <SearchBar value={search} onChange={setSearch} placeholder="Find on your list" />
          {!query && (
            <Filters
              value={active}
              onChange={setFilter}
              options={[
                { key: "all", label: `All ${left}` },
                ...categories.map(c => ({ key: c, label: `${c} ${leftIn(c)}` })),
              ]}
            />
          )}
        </View>
      )}
      {body}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  tools:    { backgroundColor: colors.teal[700], paddingBottom: 8 },
  bar:      { height: 6, borderRadius: 3, marginHorizontal: 20, marginTop: 14, backgroundColor: colors.teal[600], overflow: "hidden" },
  barFill:  { height: 6, borderRadius: 3, backgroundColor: colors.teal.lime },
  category: { flexDirection: "row", alignItems: "center", minHeight: 44, paddingHorizontal: 20, paddingTop: 10, backgroundColor: "#fff" },
  got:      { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, paddingHorizontal: 20, backgroundColor: colors.teal[50] },
  box:      { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.teal[400], alignItems: "center", justifyContent: "center" },
  boxOn:    { backgroundColor: colors.teal[700], borderColor: colors.teal[700] },
  name:     { flex: 1, fontSize: 16, fontFamily: "Inter_400Regular", color: colors.teal[900] },
  none:     { paddingTop: 24 },
  message:  { paddingHorizontal: 20, paddingVertical: 24 },
});
