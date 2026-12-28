import React from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "../../lib/icons";
import api from "../../lib/axios";
import { ErrorState, Toggle, useToast } from "../../components/shared";
import { r } from "../../components/MealRow";
import { BackHeader, t } from "../../components/TealTop";
import { colors } from "../../constants/theme";

type Prefs = Record<string, boolean>;

const SETTINGS = [
  { id: "meal_reminders",  label: "Meal reminders",     sub: "At breakfast, lunch and dinner",         initial: true  },
  { id: "water_reminders", label: "Water reminders",    sub: "Every 2 hours",                          initial: true  },
  { id: "plan_updates",    label: "Plan updates",       sub: "When your doctor changes your plan",     initial: true  },
  { id: "weight_log",      label: "Weight reminder",    sub: "Every morning",                          initial: false },
  { id: "weekly_report",   label: "Weekly report",      sub: "Your week in short, every Sunday",       initial: true  },
  { id: "promotions",      label: "Tips and app news",  sub: "Health tips and new features",           initial: false },
];

const URL = "/users/me/notification-preferences";
const KEY = ["notification-preferences"];

export default function NotificationsScreen() {
  const qc = useQueryClient();
  const { showToast } = useToast();

  const { data: prefs, isFetching, refetch } = useQuery({
    queryKey: KEY,
    queryFn: async () => (await api.get<Prefs | null>(URL)).data ?? {},
  });

  const save = useMutation({
    mutationFn: (change: Prefs) => api.post(URL, { preferences: change }),
    scope: { id: "notification-preferences" }, // one at a time: the server merges into what it last read
    onMutate: async (change) => {
      await qc.cancelQueries({ queryKey: KEY });
      qc.setQueryData<Prefs>(KEY, old => ({ ...old, ...change }));
    },
    onError: (_, change) => {
      const [id, value] = Object.entries(change)[0];
      qc.setQueryData<Prefs>(KEY, old => ({ ...old, [id]: !value }));
      showToast("That change wasn't saved. Try again.", "error");
    },
  });

  return (
    <View style={t.root}>
      <BackHeader label="Profile" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={t.top}>
          <Text style={t.title} accessibilityRole="header">Notifications</Text>
          {/* Nothing on the server reads these preferences yet. Remove this text when it does. */}
          <Text style={t.sub}>
            Your choices are saved, but the app doesn't use them yet. For now you only get messages about your plan, your doctor and your subscription.
          </Text>
        </View>

        <View style={{ paddingTop: 8 }}>
          {prefs ? SETTINGS.map(({ id, label, sub, initial }) => {
            const value = prefs[id] ?? initial;
            return (
              <View key={id} style={r.row}>
                <View style={{ flex: 1 }}>
                  <Text style={r.title}>{label}</Text>
                  <Text style={r.sub}>{sub}</Text>
                </View>
                <Toggle value={value} label={label} onToggle={next => save.mutate({ [id]: next })} />
              </View>
            );
          }) : isFetching ? (
            <ActivityIndicator color={colors.teal[700]} style={{ marginVertical: 48 }} />
          ) : (
            <ErrorState message="Your choices didn't load." onRetry={() => refetch()} />
          )}
        </View>

        <Pressable style={r.row} onPress={() => Linking.openSettings()} android_ripple={{ color: colors.teal[200] }} accessibilityRole="button">
          <View style={{ flex: 1 }}>
            <Text style={r.title}>Phone settings</Text>
            <Text style={r.sub}>Allow or block all notifications from Mitihar</Text>
          </View>
          <ExternalLink size={18} color={colors.teal.muted} />
        </Pressable>
      </ScrollView>
    </View>
  );
}
