// The server keeps no list of past notifications, so this shows what is true right now:
// the same things it sends pushes about, each opening the screen that push opens.
import React from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, ChevronRight, Flag, Stethoscope } from "../../lib/icons";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { getPendingVisits } from "../../services/profile";
import { useAuthStore } from "../../store/useAuthStore";
import { ErrorState } from "../../components/shared";
import { BackHeader, t } from "../../components/TealTop";
import { r } from "../../components/MealRow";
import { longDate, useDoctorRequest } from "../../components/doctorConnection";
import { colors } from "../../constants/theme";

const DAY = 86_400_000;

type Item = { key: string; icon: typeof Flag; title: string; body: string; when: string; open: () => void };

export default function NotificationsScreen() {
  const router = useRouter();
  const profile = useAuthStore(st => st.profile);
  const isActive = profile?.subscription_status === "active";

  const visits = useQuery({ queryKey: QUERY_KEYS.PENDING_VISITS, queryFn: getPendingVisits });
  const request = useDoctorRequest();

  const items: Item[] = (visits.data ?? []).map(v => ({
    key: `visit-${v.id}`,
    icon: Flag,
    title: "Confirm your visit",
    body: `${v.doctor_name} says you visited on ${longDate(v.visit_date)}. Nothing is charged until you answer.`,
    when: v.created_at ?? v.visit_date,
    open: () => router.dismissTo("/(tabs)"),
  }));

  const expiry = profile?.token_1_expiry;
  if (isActive && profile.expiring_soon && expiry) {
    const days = Math.max(0, Math.ceil((new Date(expiry).getTime() - Date.now()) / DAY));
    items.push({
      key: "expiring",
      icon: CalendarClock,
      title: days === 0 ? "Your plan ends today" : `Your plan ends in ${days} ${days === 1 ? "day" : "days"}`,
      body: profile.renewal_requested ? "You asked to renew. Your doctor hasn't approved it yet." : "Ask your doctor to renew it to keep your meals.",
      when: new Date().toISOString(),
      open: () => router.dismissTo("/(tabs)/profile"),
    });
  } else if (profile && !isActive && profile.doctor_id) {
    items.push({
      key: "ended",
      icon: CalendarClock,
      title: "Your plan isn't active",
      body: profile.renewal_requested ? "You asked to renew. Your doctor hasn't approved it yet." : "Ask your doctor for a new code to get your meals back.",
      when: expiry ?? new Date().toISOString(),
      open: () => router.push("/doctor/connection-status"),
    });
  }

  const req = request.data;
  const toDoctor = () => router.push("/doctor/connection-status");
  if (!isActive && req?.status === "pending" && req.requested_at) {
    items.push({ key: "request", icon: Stethoscope, title: "Waiting for your doctor", body: "They haven't answered your request yet.", when: req.requested_at, open: toDoctor });
  } else if (!isActive && req?.status === "rejected" && req.responded_at) {
    items.push({ key: "request", icon: Stethoscope, title: "Your request wasn't accepted", body: "You can ask another doctor.", when: req.responded_at, open: toDoctor });
  } else if (isActive && req?.status === "accepted" && req.responded_at && Date.now() - new Date(req.responded_at).getTime() < 7 * DAY) {
    items.push({ key: "request", icon: Stethoscope, title: "Your doctor accepted your request", body: "You're connected now.", when: req.responded_at, open: toDoctor });
  }

  items.sort((a, b) => new Date(b.when).getTime() - new Date(a.when).getTime());

  const loading = (!visits.data && visits.isFetching) || (!req && !!profile && request.isFetching);
  const failed = !visits.data || !req;
  const known = !loading && !failed;

  return (
    <View style={t.root}>
      <BackHeader label="Notifications" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={t.top}>
          <Text style={t.title} accessibilityRole="header">
            {items.length ? `${items.length} ${items.length === 1 ? "update" : "updates"}` : known ? "You're up to date" : "Your updates"}
          </Text>
          {known && !items.length && <Text style={t.sub}>Nothing needs you right now.</Text>}
        </View>

        <View style={{ paddingTop: 8 }}>
          {items.map(({ key, icon: Icon, title, body, when, open }) => (
            <Pressable key={key} style={r.row} onPress={open} android_ripple={{ color: colors.teal[200] }} accessibilityRole="button">
              <Icon size={20} color={colors.teal[700]} />
              <View style={{ flex: 1 }}>
                <Text style={r.title}>{title}</Text>
                <Text style={r.sub}>{body}</Text>
                {(key.startsWith("visit") || key === "request") && <Text style={r.sub}>{longDate(when)}</Text>}
              </View>
              <ChevronRight size={18} color={colors.teal.muted} />
            </Pressable>
          ))}
        </View>

        {loading ? (
          <ActivityIndicator size="large" color={colors.teal[700]} style={{ marginVertical: 48 }} />
        ) : failed ? (
          <ErrorState message="Some updates didn't load." onRetry={() => { visits.refetch(); request.refetch(); }} />
        ) : (
          <>
            <Text style={t.section}>What shows here</Text>
            <Text style={t.note}>Visits to confirm, answers from your doctor, and when your plan is ending. Older ones aren't kept.</Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}
