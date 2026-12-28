import React, { useEffect } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CopilotStep, walkthroughable } from "react-native-copilot";
import { Bell, ChevronRight, Info, LogOut, Shield } from "../../lib/icons";
import { getApiError } from "../../lib/getApiError";
import { useAuthStore } from "../../store/useAuthStore";
import { AnimatedPressable, Button, useToast } from "../../components/shared";
import { r } from "../../components/MealRow";
import { t } from "../../components/TealTop";
import { logoutPatient } from "../../services/auth";
import { getMyProfile, requestRenewal } from "../../services/profile";
import { calcBMI, computeHealthStats } from "../../utils/calculations";
import { colors } from "../../constants/theme";

// View forwards its ref, which react-native-copilot needs to measure the header.
const CopilotView = walkthroughable(View);

const MENU = [
  { icon: Bell,   label: "Notifications",        path: "/profile/notifications" },
  { icon: Shield, label: "Account and security", path: "/profile/account" },
  { icon: Info,   label: "About and disclaimer", path: "/profile/about" },
] as const;

function Fact({ title, sub, value }: { title: string; sub?: string; value: string }) {
  return (
    <View style={r.row} accessible>
      <View style={{ flex: 1 }}>
        <Text style={r.title}>{title}</Text>
        {!!sub && <Text style={r.sub}>{sub}</Text>}
      </View>
      <Text style={r.value}>{value}</Text>
    </View>
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const { profile, logout, setProfile } = useAuthStore();
  const queryClient = useQueryClient();

  // Always refresh profile from server when the tab is opened so subscription
  // status, BMI, TDEE and token data are always current.
  useEffect(() => {
    getMyProfile()
      .then(setProfile)
      .catch(() => {});
  }, []);

  // New accounts start with a height and weight of 0, meaning none yet.
  const bmi = profile?.weight_kg && profile.height_cm ? calcBMI(profile.weight_kg, profile.height_cm) : null;
  const stats = profile?.date_of_birth && profile.weight_kg && profile.height_cm
    ? computeHealthStats({
        weight_kg:      profile.weight_kg,
        height_cm:      profile.height_cm,
        date_of_birth:  profile.date_of_birth,
        gender:         profile.gender,
        activity_level: profile.activity_level,
      })
    : null;

  const logoutMut = useMutation({
    mutationFn: async () => {
      try { await logoutPatient(); } catch {}
      await logout();
      // Clear all cached query data so a different account logging in
      // on the same device never sees the previous user's meals, progress
      // or profile data, even briefly before the first fresh fetch.
      queryClient.clear();
      showToast("You're logged out", "success");
      router.replace("/(auth)/login");
    },
  });

  const token1Active = profile?.token_1_active ?? false;
  const renewalRequested = profile?.renewal_requested ?? false;
  const expiringSoon = profile?.expiring_soon ?? false;
  const daysLeft = profile?.token_1_expiry
    ? Math.max(0, Math.ceil((new Date(profile.token_1_expiry).getTime() - Date.now()) / 86_400_000))
    : null;
  const showRenewalBtn = token1Active && daysLeft !== null && daysLeft <= 4 && !renewalRequested;

  const renewalMut = useMutation({
    mutationFn: () => requestRenewal(),
    onSuccess: () => {
      const current = useAuthStore.getState().profile;
      if (current) setProfile({ ...current, renewal_requested: true });
      showToast("Your doctor has your renewal request", "success");
    },
    onError: (err) => showToast(getApiError(err, "Your request wasn't sent. Try again."), "error"),
  });

  return (
    <ScrollView style={t.root} contentContainerStyle={{ paddingBottom: 32 }} showsVerticalScrollIndicator={false}>
      <View style={t.top}>
        <CopilotStep text="Manage your details, subscription, and settings here." order={4} name="profile">
          <CopilotView style={s.header}>
            <Text style={t.headerText}>Profile</Text>
          </CopilotView>
        </CopilotStep>
        <View style={s.identity}>
          <View style={{ flex: 1 }}>
            <Text style={[t.title, s.flush]} accessibilityRole="header">{profile?.name ?? "Your profile"}</Text>
            {!!profile?.email && <Text style={[t.sub, s.flush]}>{profile.email}</Text>}
            {!!profile?.phone && <Text style={[t.sub, s.flush]}>{profile.phone}</Text>}
          </View>
          <View style={s.avatar}>
            {profile?.profile_picture_url
              ? <Image source={{ uri: profile.profile_picture_url }} style={s.photo} contentFit="cover" accessibilityLabel="Your photo" />
              : <Text style={s.initial} accessible={false}>{(profile?.name?.trim()[0] ?? "?").toUpperCase()}</Text>}
          </View>
        </View>
        <AnimatedPressable style={s.edit} onPress={() => router.push("/profile/edit-profile")} accessibilityRole="button">
          <Text style={t.headerText}>Edit profile</Text>
        </AnimatedPressable>
      </View>

      <Text style={t.section} accessibilityRole="header">Your plan</Text>
      <View style={[r.row, s.plan]} accessible>
        <View style={{ flex: 1 }}>
          <Text style={r.title}>
            {renewalRequested ? "Renewal requested"
              : expiringSoon ? "Your plan ends soon"
              : token1Active ? "Active"
              : "No active plan"}
          </Text>
          {renewalRequested
            ? <Text style={r.sub}>Waiting for your doctor to approve it</Text>
            : !token1Active && <Text style={r.sub}>Enter your doctor's code to start</Text>}
          {!!profile?.token_1 && <Text style={r.sub}>Your patient ID is {profile.token_1}</Text>}
        </View>
        {daysLeft !== null && token1Active && (
          <Text style={r.value}>{daysLeft} {daysLeft === 1 ? "day" : "days"} left</Text>
        )}
      </View>
      {daysLeft !== null && token1Active && (
        <View style={s.bar}>
          <View style={[s.barFill, { width: `${Math.min(100, (daysLeft / 30) * 100)}%` }, expiringSoon && { backgroundColor: colors.warm[600] }]} />
        </View>
      )}
      {!!profile && !token1Active && (
        <View style={s.action}><Button label="Activate plan" onPress={() => router.push("/doctor/activate")} /></View>
      )}
      {showRenewalBtn && (
        <View style={s.action}><Button label="Ask to renew" haptic loading={renewalMut.isPending} onPress={() => renewalMut.mutate()} /></View>
      )}

      <Text style={t.section} accessibilityRole="header">Your health</Text>
      <Fact title="Weight" value={profile?.weight_kg ? `${profile.weight_kg} kg` : "Not set"} />
      <Fact title="Goal weight" value={profile?.target_weight_kg ? `${profile.target_weight_kg} kg` : "Not set"} />
      <Fact title="BMI" sub="Your weight compared with your height" value={bmi ? bmi.toFixed(1) : "Not known"} />
      <Fact title="Energy you use in a day" sub="Also called TDEE" value={stats ? `${stats.tdee.toLocaleString("en-IN")} kcal` : "Not known"} />

      <Text style={t.section} accessibilityRole="header">Settings</Text>
      {MENU.map(({ icon: Icon, label, path }) => (
        <Pressable key={label} style={r.row} onPress={() => router.push(path)} android_ripple={{ color: colors.teal[200] }} accessibilityRole="button">
          <Icon size={20} color={colors.teal[700]} />
          <Text style={[r.title, { flex: 1 }]}>{label}</Text>
          <ChevronRight size={18} color={colors.teal.muted} />
        </Pressable>
      ))}

      <Pressable
        style={s.logout}
        disabled={logoutMut.isPending}
        onPress={() => logoutMut.mutate()}
        android_ripple={{ color: colors.errorBg }}
        accessibilityRole="button"
      >
        <LogOut size={20} color={colors.error} />
        <Text style={[r.title, { color: colors.error }]}>{logoutMut.isPending ? "Logging out" : "Log out"}</Text>
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  header:   { minHeight: 48, justifyContent: "center", paddingHorizontal: 20, marginTop: 6 },
  identity: { flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 20 },
  flush:    { paddingHorizontal: 0 },
  avatar:   { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.teal[600], alignItems: "center", justifyContent: "center", overflow: "hidden" },
  photo:    { width: 64, height: 64 },
  initial:  { fontSize: 26, fontFamily: "Inter_600SemiBold", color: "#fff" },
  edit:     { alignSelf: "flex-start", minHeight: 48, justifyContent: "center", marginLeft: 20, marginTop: 16, paddingHorizontal: 20, borderRadius: 14, borderWidth: 1.5, borderColor: colors.teal[400] },
  plan:     { borderBottomWidth: 0 },
  bar:      { height: 6, borderRadius: 3, marginHorizontal: 20, marginBottom: 8, backgroundColor: colors.teal[200], overflow: "hidden" },
  barFill:  { height: 6, borderRadius: 3, backgroundColor: colors.teal[700] },
  action:   { paddingHorizontal: 20, paddingTop: 8 },
  logout:   { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 56, paddingHorizontal: 20, marginTop: 28 },
});
