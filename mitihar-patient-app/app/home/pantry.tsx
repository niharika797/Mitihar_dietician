import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, SectionList, StyleSheet, Text, TextInput, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { Check, Plus, X } from "../../lib/icons";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { getPantry, getPantrySuggestions, togglePantryItem } from "../../services/meals";
import { ErrorState, useToast } from "../../components/shared";
import { Filters, SearchBar } from "../../components/ListTools";
import { BackHeader, t } from "../../components/TealTop";
import { r } from "../../components/MealRow";
import { colors } from "../../constants/theme";
import type { PantryItem, PantryResponse, PantrySuggestion } from "../../types";

type Row = PantryItem & { reason?: string };
type Change = { item: PantryItem; have: boolean; quantity: number | null };

const PANTRY = ["meal-plan", "pantry"];
const TOGGLE = ["pantry-toggle"];

export default function PantryScreen() {
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [tab, setTab] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const searching = !!search.trim();

  const pantry = useQuery({ queryKey: QUERY_KEYS.PANTRY(), queryFn: () => getPantry() });
  const results = useQuery({
    queryKey: QUERY_KEYS.PANTRY(debounced),
    queryFn: () => getPantry(debounced),
    enabled: !!debounced,
  });
  const suggestions = useQuery({ queryKey: QUERY_KEYS.PANTRY_SUGGESTIONS, queryFn: getPantrySuggestions });

  // The server drops a suggestion once it is at home. Keep the first list for this
  // visit, so rows don't move under the patient's finger.
  const firstSuggestions = useRef<PantrySuggestion[] | null>(null);
  if (!firstSuggestions.current && suggestions.data && !suggestions.isFetching) firstSuggestions.current = suggestions.data;
  const firstTab = useRef<string | null>(null);
  if (!firstTab.current && pantry.data) firstTab.current = pantry.data.have_count ? "home" : "add";

  // The server lists only the 80 most used ingredients, so remember the others touched on this visit.
  const [touched, setTouched] = useState<Record<number, PantryItem>>({});

  // Changes this one item only, so quick taps on others are never undone.
  const put = (from: PantryItem, to: PantryItem) => {
    setTouched(old => ({ ...old, [to.ingredient_id]: to }));
    qc.setQueriesData<PantryResponse | PantrySuggestion[]>({ queryKey: PANTRY }, old =>
      !old || Array.isArray(old) ? old : {
        have_count: old.have_count + Number(to.have) - Number(from.have),
        items: old.items.map(i => i.ingredient_id === to.ingredient_id ? { ...i, have: to.have, quantity_g: to.quantity_g } : i),
      });
  };

  const toggle = useMutation({
    mutationKey: TOGGLE,
    scope: { id: "pantry" }, // one at a time, so changes to the same item arrive in order
    mutationFn: ({ item, have, quantity }: Change) => togglePantryItem(item.ingredient_id, have, quantity),
    onMutate: async ({ item, have, quantity }) => {
      await qc.cancelQueries({ queryKey: PANTRY });
      put(item, { ...item, have, quantity_g: quantity });
    },
    onError: (_, { item, have, quantity }) => {
      put({ ...item, have, quantity_g: quantity }, item);
      showToast(`${item.name} wasn't saved. Try again.`, "error");
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: TOGGLE }) > 1) return; // the last one refreshes for all
      qc.invalidateQueries({ queryKey: PANTRY });
      qc.invalidateQueries({ queryKey: QUERY_KEYS.WEEK_PLAN });      // re-rank combos by new coverage
      qc.invalidateQueries({ queryKey: QUERY_KEYS.SHOPPING_LIST });  // list subtracts the pantry
    },
  });

  // 0 grams means it ran out, so it is no longer at home.
  const change = (item: PantryItem, have: boolean, quantity: number | null = null) =>
    toggle.mutate({ item, have, quantity });

  const items = pantry.data?.items ?? [];
  const listed = new Map(items.map(i => [i.ingredient_id, i]));
  const current = (row: Row): Row => ({ ...row, ...(listed.get(row.ingredient_id) ?? touched[row.ingredient_id]) });

  const atHome = [...items, ...Object.values(touched).filter(i => !listed.has(i.ingredient_id))]
    .filter(i => i.have)
    .sort((a, b) => a.name.localeCompare(b.name));
  const haveCount = pantry.data?.have_count ?? 0;
  const unlisted = haveCount - atHome.length;

  const suggested: Row[] = (firstSuggestions.current ?? []).map(x => current({ ...x, have: false, quantity_g: null }));
  const suggestedIds = new Set(suggested.map(x => x.ingredient_id));
  // Added on this visit stays in place, ticked. At home from before is on the other tab.
  const common = items.filter(i => !suggestedIds.has(i.ingredient_id) && (!i.have || touched[i.ingredient_id]));

  const view = searching ? "search" : tab ?? firstTab.current ?? "add";
  const found: Row[] = (results.data?.items ?? []).map(current);
  const waiting = view === "search" ? results.isLoading || search.trim() !== debounced 
    : pantry.isLoading || (view === "add" && !firstSuggestions.current && suggestions.isFetching); // or they push the rows down when they arrive
  const failed = view === "search" ? !results.data : !pantry.data;

  const sections: { title: string; data: Row[] }[] = view === "search" ? [{ title: "", data: found }]
    : view === "home" ? [{ title: "", data: atHome }]
    : [{ title: "Good for your health", data: suggested }, { title: "Common ingredients", data: common }];

  let body: React.ReactNode;
  if (waiting) {
    body = <ActivityIndicator size="large" color={colors.teal[700]} style={{ marginVertical: 48 }} />;
  } else if (failed) {
    body = (
      <ErrorState
        message={view === "search" ? "The search didn't work." : "Your pantry didn't load."}
        onRetry={() => { (view === "search" ? results : pantry).refetch(); }}
      />
    );
  } else {
    body = (
      <SectionList
        key={view}
        sections={sections.filter(x => x.data.length)}
        keyExtractor={i => String(i.ingredient_id)}
        stickySectionHeadersEnabled
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 32 }}
        ListHeaderComponent={view === "search" ? null : (
          <View style={t.top}>
            <Text style={t.title} accessibilityRole="header">{haveCount ? `${haveCount} at home` : "What's at home?"}</Text>
            <Text style={t.sub}>We suggest meals you can cook with it, and leave it off your shopping list.</Text>
          </View>
        )}
        renderSectionHeader={({ section }) => section.title ? (
          <View style={s.heading}><Text style={r.title} accessibilityRole="header">{section.title}</Text></View>
        ) : null}
        ListEmptyComponent={view === "home" && unlisted > 0 ? null : (
          <Text style={[t.note, s.none]}>
            {view === "search" ? `No ingredient matches "${debounced}". Try its English name.`
              : "Nothing here yet. Tap Add to pick what you have."}
          </Text>
        )}
        ListFooterComponent={view === "home" && unlisted > 0 ? (
          <Text style={[t.note, s.none]}>{unlisted} more at home. Search by name to see or remove {unlisted === 1 ? "it" : "them"}.</Text>
        ) : null}
        renderItem={({ item }) => view === "home"
          ? <AtHomeRow item={item} onChange={change} />
          : <AddRow item={item} onChange={change} />}
      />
    );
  }

  return (
    <KeyboardAvoidingView style={t.root} behavior="padding">
      <BackHeader label="My pantry" />
      <View style={s.tools}>
        <SearchBar value={search} onChange={setSearch} placeholder="Search ingredients" />
        {!searching && (
          <Filters
            value={view}
            onChange={setTab}
            options={[{ key: "home", label: `At home ${haveCount}` }, { key: "add", label: "Add" }]}
          />
        )}
      </View>
      {body}
    </KeyboardAvoidingView>
  );
}

type OnChange = (item: PantryItem, have: boolean, quantity?: number | null) => void;

function Name({ item }: { item: Row }) {
  const reason = item.reason?.replace(" — ", ", ").replace(/^./, c => c.toUpperCase());
  const sub = [item.name_hindi, reason].filter(Boolean).join(". ");
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.name}>{item.name}</Text>
      {!!sub && <Text style={r.sub}>{sub}</Text>}
    </View>
  );
}

/** One tap adds it, another takes it off. */
function AddRow({ item, onChange }: { item: Row; onChange: OnChange }) {
  return (
    <Pressable
      style={r.row}
      android_ripple={{ color: colors.teal[200] }}
      onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onChange(item, !item.have); }}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: item.have }}
      accessibilityLabel={`${item.name}, at home`}
    >
      <Name item={item} />
      <View style={[s.add, item.have && { backgroundColor: colors.teal[700] }]}>
        {item.have ? <Check size={18} color="#fff" strokeWidth={3} /> : <Plus size={18} color={colors.teal[700]} strokeWidth={2.5} />}
      </View>
    </Pressable>
  );
}

function AtHomeRow({ item, onChange }: { item: Row; onChange: OnChange }) {
  // Grams are optional. Typing sends one request per pause, not per keystroke. Empty
  // means "amount unknown" rather than 0, which would read as out of stock.
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; send: () => void } | null>(null);

  const cancel = () => { if (pending.current) clearTimeout(pending.current.timer); pending.current = null; };
  const type = (text: string) => {
    setDraft(text);
    cancel();
    const trimmed = text.trim();
    const grams = trimmed === "" ? null : Number(trimmed);
    if (grams !== null && (Number.isNaN(grams) || grams < 0)) return;
    const send = () => { cancel(); if (grams !== item.quantity_g) onChange(item, grams !== 0, grams); };
    pending.current = { timer: setTimeout(send, 300), send };
  };
  // Leaving the screen sends an amount that is still waiting.
  useEffect(() => () => pending.current?.send(), []);
  // The saved amount changed, or a failed save put the old one back.
  useEffect(() => { if (!pending.current) setDraft(null); }, [item.quantity_g]);

  return (
    <View style={[r.row, { paddingRight: 8 }]}>
      <Name item={item} />
      <View style={s.grams}>
        <TextInput
          style={s.gramsInput}
          keyboardType="number-pad"
          maxLength={6}
          placeholder="Amount"
          placeholderTextColor={colors.teal.muted}
          value={draft ?? (item.quantity_g == null ? "" : String(item.quantity_g))}
          onChangeText={type}
          accessibilityLabel={`Grams of ${item.name}, optional`}
        />
        <Text style={r.sub}>g</Text>
      </View>
      <Pressable
        style={s.remove}
        onPress={() => { cancel(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); onChange(item, false); }}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${item.name}`}
      >
        <X size={18} color={colors.teal.muted} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  tools:      { backgroundColor: colors.teal[700], paddingBottom: 8 },
  heading:    { minHeight: 44, justifyContent: "center", paddingHorizontal: 20, paddingTop: 10, backgroundColor: "#fff" },
  name:       { fontSize: 16, fontFamily: "Inter_400Regular", color: colors.teal[900] },
  add:        { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.teal[100], alignItems: "center", justifyContent: "center" },
  grams:      { flexDirection: "row", alignItems: "center", gap: 6 },
  gramsInput: { width: 76, height: 48, fontSize: 15, fontFamily: "Inter_400Regular", color: colors.teal[900], textAlign: "right" },
  remove:     { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  none:       { paddingTop: 24 },
});
