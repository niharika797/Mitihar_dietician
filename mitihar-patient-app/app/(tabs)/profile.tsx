import React, { useCallback, useEffect, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { CopilotStep, walkthroughable } from "react-native-copilot";
import { Bell, ChevronRight, Info, LogOut, Shield } from "../../lib/icons";
import { getApiError } from "../../lib/getApiError";
import { useAuthStore } from "../../store/useAuthStore";
import { AnimatedPressable, Button, useToast } from "../../components/shared";
import { r } from "../../components/MealRow";
import { t } from "../../components/TealTop";
import { getMyProfile, requestRenewal } from "../../services/profile";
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

  // Always refresh profile from server when the tab is opened so subscription
  // status, BMI, TDEE and token data are always current.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const refresh = useCallback(() => {
    getMyProfile().then(p => { setProfile(p); setRefreshFailed(false); }).catch(() => setRefreshFailed(true));
  }, []);
  useEffect(refresh, []);

  const kcal = (n?: number) => n ? `${Math.round(n).toLocaleString("en-IN")} kcal` : "Not known";
  const list = (items?: string[]) => items?.filter(i => !i.startsWith("None")).join(", ") || "None";

  const logoutMut = useMutation({
    mutationFn: async () => {
      await logout(); // AuthGate then shows the login screen
      showToast("You're logged out", "success");
    },
  });
  const askLogout = () => {
    if (Platform.OS === "web") { // Alert does nothing there
      if (window.confirm("Log out of Mitihar?")) logoutMut.mutate();
      return;
    }
    Alert.alert("Log out of Mitihar?", undefined, [
      { text: "Cancel", style: "cancel" },
      { text: "Log out", style: "destructive", onPress: () => logoutMut.mutate() },
    ]);
  };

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

      {refreshFailed && (
        <Pressable style={r.row} onPress={refresh} accessibilityRole="button">
          <Text style={[r.sub, { flex: 1 }]}>Couldn't refresh, so this may be out of date.</Text>
          <Text style={r.action}>Try again</Text>
        </Pressable>
      )}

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
      <Fact title="BMI" sub="Your weight compared with your height" value={profile?.bmi ? profile.bmi.toFixed(1) : "Not known"} />
      <Fact title="Energy you use in a day" sub="Also called TDEE" value={kcal(profile?.tdee)} />
      <Fact title="Daily target" sub="What your meal plan aims for" value={kcal(profile?.daily_calorie_target)} />
      <Pressable style={r.row} onPress={() => router.push("/profile/health")} android_ripple={{ color: colors.teal[200] }} accessibilityRole="button">
        <View style={{ flex: 1 }}>
          <Text style={r.title}>Allergies and conditions</Text>
          <Text style={r.sub}>Allergies: {list(profile?.food_allergies)}</Text>
          <Text style={r.sub}>Conditions: {list(profile?.medical_conditions)}</Text>
        </View>
        <ChevronRight size={18} color={colors.teal.muted} />
      </Pressable>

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
        onPress={askLogout}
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
