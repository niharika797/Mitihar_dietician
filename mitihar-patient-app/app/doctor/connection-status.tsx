import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Copy, KeyRound, Search } from "../../lib/icons";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { getMyProfile, getMyVisit } from "../../services/profile";
import { useAuthStore } from "../../store/useAuthStore";
import { ErrorState, useToast } from "../../components/shared";
import { BackHeader, t } from "../../components/TealTop";
import { r } from "../../components/MealRow";
import { HeroMessage } from "../../components/NextMealHero";
import { doctorPlace, doctorRecord, longDate, useDoctor, useDoctorRequest } from "../../components/doctorConnection";
import { colors } from "../../constants/theme";

// @react-native-clipboard/clipboard requires a native build; not available in Expo Go.
// Lazy-require with fallback so the module loads in both environments.
let Clipboard: { setString: (text: string) => void } | null = null;
try {
  Clipboard = require("@react-native-clipboard/clipboard").default;
} catch {
  Clipboard = null;
}

export default function ConnectionStatusScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const { profile, setProfile } = useAuthStore();
  const qc = useQueryClient();
  const isActive = profile?.subscription_status === "active";

  const { data: request, isFetched, isFetching, refetch } = useDoctorRequest(true);

  const [refreshed, setRefreshed] = useState(false);
  const refreshProfile = () => getMyProfile().then((p) => {
    setProfile(p);
    setRefreshed(true);
    qc.invalidateQueries({ queryKey: QUERY_KEYS.ME });
  });

  // ── When request is accepted, refresh the profile so JWT sub_status syncs
  const prevStatus = useRef<string | null>(null);
  useEffect(() => {
    const current = request?.status;
    const justAccepted = prevStatus.current === "pending" && current === "accepted";
    if (justAccepted || (current === "accepted" && !profile?.doctor_id)) {
      refreshProfile().then(() => { if (justAccepted) showToast("Your doctor accepted your request", "success"); }).catch(() => {});
    }
    prevStatus.current = current ?? null;
  }, [request?.status]);

  const { data: visit, isError: visitFailed, refetch: refetchVisit } = useQuery({
    queryKey: QUERY_KEYS.MY_VISIT,
    queryFn: getMyVisit,
    enabled: isActive,
    staleTime: 60_000,
  });

  const isPending = !isActive && request?.status === "pending";
  const isRejected = !isActive && request?.status === "rejected" && !profile?.doctor_id;
  const doctor = useDoctor(isActive ? profile?.doctor_id : isPending || isRejected ? request?.doctor_id : profile?.doctor_id);
  const planEnds = profile?.subscription_end_date ?? profile?.token_1_expiry;

  const toCode = () => router.push("/doctor/activate");
  const toFind = () => router.push("/doctor/find-doctor");

  let hero: React.ReactNode;
  let other: "code" | "find" | null = null;
  if (isActive) {
    hero = (
      <HeroMessage
        title={doctor?.name ?? profile?.doctor_name ?? "You're connected"}
        body={doctor ? `Your doctor${doctor.specialization ? `, ${doctor.specialization}` : ""}` : "Your doctor makes your meal plan."}
        action="See today's meals"
        onAction={() => router.replace("/(tabs)")}
      />
    );
  } else if (!profile || (!request && !isFetched)) {
    hero = <ActivityIndicator color="#fff" style={{ marginVertical: 48 }} />;
  } else if (!request) {
    hero = <HeroMessage title="This didn't load" body="Check your internet connection, then try again." action={isFetching ? "Trying again" : "Try again"} onAction={() => refetch()} />;
  } else if (isPending) {
    hero = (
      <HeroMessage
        title={doctor ? `Waiting for ${doctor.name}` : "Waiting for your doctor"}
        body="They're looking at your request. This page updates by itself."
        action="Go to Home"
        onAction={() => router.replace("/(tabs)")}
      />
    );
  } else if (isRejected) {
    hero = <HeroMessage title="Your request wasn't accepted" body="You can ask another doctor." action="Find another doctor" onAction={toFind} />;
    other = "code";
  } else if (request.status === "accepted" && !profile.doctor_id && !refreshed) {
    // Accepted, but the profile on this phone may be old. If a fresh one has no doctor either,
    // the patient was disconnected later: the server keeps the old request as "accepted".
    hero = (
      <HeroMessage
        title="Your doctor accepted your request"
        body="Getting your plan. If this stays, tap Refresh."
        action="Refresh"
        onAction={() => { refreshProfile().catch(() => showToast("Couldn't refresh. Try again.", "error")); }}
      />
    );
  } else if (profile.doctor_id) {
    hero = (
      <HeroMessage
        title="Your plan isn't active"
        body={profile.renewal_requested
          ? "You asked to renew. It starts again once your doctor approves."
          : "Ask your doctor for a new code, then enter it here."}
        action="Enter a code"
        onAction={toCode}
      />
    );
    other = "find";
  } else {
    hero = <HeroMessage title="Start with a doctor" body="A certified dietician makes a meal plan just for you." action="Find a doctor" onAction={toFind} />;
    other = "code";
  }

  const copyCode = () => {
    if (!visit?.token_2) return;
    Clipboard?.setString(visit.token_2);
    showToast("Visit code copied", "success");
  };

  const place = doctor && doctorPlace(doctor);
  const record = doctor && doctorRecord(doctor);

  return (
    <View style={t.root}>
      <BackHeader label="Your doctor" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={t.top}>{hero}</View>

        <View style={{ paddingTop: 8 }}>
          {!isActive && doctor && <Detail label="Doctor" value={doctor.name} sub={doctor.specialization} />}
          {!!place && <Detail label="Clinic" value={place} />}
          {!!record && <Detail label="Record" value={record} />}
          {isPending && request?.requested_at && <Detail label="Request sent" value={longDate(request.requested_at)} />}
          {isRejected && !!request?.rejection_note && <Detail label="Note from the doctor" value={request.rejection_note} />}
          {(isActive || !!profile?.doctor_id) && planEnds && (
            <Detail label={new Date(planEnds) < new Date() ? "Plan ended" : "Plan active until"} value={longDate(planEnds)} />
          )}
        </View>

        {isActive && (
          <>
            <Text style={t.section} accessibilityRole="header">Your visit code</Text>
            {visit?.has_visit ? (
              <>
                <Text style={t.note}>Show this to your doctor at each clinic visit.</Text>
                <View style={s.code}>
                  <Text style={s.codeText} selectable>{visit.token_2}</Text>
                  {Clipboard && (
                    <Pressable onPress={copyCode} style={s.copy} accessibilityRole="button" accessibilityLabel="Copy visit code">
                      <Copy size={20} color={colors.teal[700]} />
                    </Pressable>
                  )}
                </View>
                <Detail label="Visits this cycle" value={String(visit.visit_counter)} />
                {visit.cycle_expiry && <Detail label="Cycle ends" value={longDate(visit.cycle_expiry)} />}
              </>
            ) : visit ? (
              <Text style={t.note}>You don't have one yet. Ask your doctor at your next visit.</Text>
            ) : visitFailed ? (
              <ErrorState message="Your visit code didn't load." onRetry={() => refetchVisit()} />
            ) : (
              <ActivityIndicator color={colors.teal[700]} style={{ marginVertical: 24 }} />
            )}
          </>
        )}

        {other && (
          <Pressable
            style={r.row}
            onPress={other === "code" ? toCode : toFind}
            android_ripple={{ color: colors.teal[200] }}
            accessibilityRole="button"
          >
            {other === "code" ? <KeyRound size={20} color={colors.teal[700]} /> : <Search size={20} color={colors.teal[700]} />}
            <Text style={[r.title, { flex: 1 }]}>{other === "code" ? "I have a code from my doctor" : "Find another doctor"}</Text>
            <ChevronRight size={18} color={colors.teal.muted} />
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

function Detail({ label, value, sub }: { label: string; value: string; sub?: string | null }) {
  return (
    <View style={r.row} accessible>
      <View style={{ flex: 1 }}>
        <Text style={r.sub}>{label}</Text>
        <Text style={r.title}>{value}</Text>
        {!!sub && <Text style={r.sub}>{sub}</Text>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  code:     { flexDirection: "row", alignItems: "center", minHeight: 64, marginHorizontal: 12, marginTop: 8, marginBottom: 6, paddingLeft: 16, paddingRight: 8, borderRadius: 14, backgroundColor: colors.teal[100] },
  codeText: { flex: 1, fontSize: 20, letterSpacing: 2, fontFamily: "Inter_600SemiBold", color: colors.teal[900] },
  copy:     { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
});
