import React, { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listDoctors, requestDoctor, type PublicDoctor } from "../../services/profile";
import { Button, ErrorState, useToast } from "../../components/shared";
import { BackHeader, t } from "../../components/TealTop";
import { SearchBar } from "../../components/ListTools";
import { r } from "../../components/MealRow";
import { doctorPlace, doctorRecord, httpStatus, useDoctorRequest } from "../../components/doctorConnection";
import { getApiError } from "../../lib/getApiError";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { useAuthStore } from "../../store/useAuthStore";
import { colors } from "../../constants/theme";

export default function FindDoctorScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const myDoctorId = useAuthStore(st => st.profile?.subscription_status === "active" ? st.profile.doctor_id : undefined);
  const { data: request } = useDoctorRequest();
  const [requestedIds, setRequestedIds] = useState<Set<number>>(new Set());

  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 400);
    return () => clearTimeout(timer);
  }, [search]);

  const { data: doctors, isError, isRefetching, refetch } = useQuery({
    queryKey: QUERY_KEYS.DOCTORS(debounced || undefined),
    queryFn: () => listDoctors(debounced || undefined),
    staleTime: 5 * 60 * 1000, // 5 minutes — doctor list doesn't change often
    placeholderData: keepPreviousData,
  });

  const requestMut = useMutation({
    mutationFn: (id: number) => requestDoctor(id),
    onSuccess: (_, id) => {
      setRequestedIds(prev => new Set([...prev, id]));
      qc.invalidateQueries({ queryKey: QUERY_KEYS.REQUEST_STATUS });
      showToast("Request sent", "success");
    },
    // 409: already sent, or already connected. Nothing went wrong, so don't show it as an error.
    onError: (err) => showToast(getApiError(err, "Your request wasn't sent. Try again."), httpStatus(err) === 409 ? "info" : "error"),
  });

  const labelFor = (d: PublicDoctor) =>
    d.id === myDoctorId ? "Your doctor"
      : requestedIds.has(d.id) || (request?.status === "pending" && request.doctor_id === d.id) ? "Request sent"
      : !d.is_accepting ? "Not taking new patients"
      : null;

  return (
    <View style={t.root}>
      <BackHeader label="Find a doctor" />
      {/* Fixed, so the search stays in reach while the list scrolls. */}
      <View style={t.top}>
        <SearchBar value={search} onChange={setSearch} placeholder="Name, speciality or city" />
      </View>

      {doctors ? (
        <FlatList
          data={doctors}
          keyExtractor={d => String(d.id)}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: 32 }}
          refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => refetch()} colors={[colors.teal[700]]} tintColor={colors.teal[700]} />}
          ListHeaderComponent={doctors.length ? <Text style={[t.note, { paddingTop: 16 }]}>{doctors.length} {doctors.length === 1 ? "doctor" : "doctors"}</Text> : null}
          ListEmptyComponent={
            <View style={{ paddingTop: 24 }}>
              <Text style={t.section}>{debounced ? "No doctors found" : "No doctors yet"}</Text>
              <Text style={t.note}>
                {debounced ? `Nothing matches "${debounced}". Try a city or a shorter name.` : "No doctors are listed right now. Try again later."}
              </Text>
            </View>
          }
          renderItem={({ item: d }) => {
            const blocked = labelFor(d);
            const place = doctorPlace(d);
            const record = doctorRecord(d);
            return (
              <View style={s.doctor}>
                <Text style={s.name}>{d.name}</Text>
                {!!d.specialization && <Text style={r.sub}>{d.specialization}</Text>}
                {!!record && <Text style={s.line}>{record}</Text>}
                {!!place && <Text style={r.sub}>{place}</Text>}
                {blocked ? <Text style={s.blocked}>{blocked}</Text> : (
                  <View style={{ marginTop: 12 }}>
                    <Button
                      label="Send request"
                      accessibilityLabel={`Send request to ${d.name}`}
                      haptic
                      loading={requestMut.isPending && requestMut.variables === d.id}
                      disabled={requestMut.isPending}
                      // Skipped if the patient has already left this screen.
                      onPress={() => requestMut.mutate(d.id, { onSuccess: () => router.push("/doctor/connection-status") })}
                    />
                  </View>
                )}
              </View>
            );
          }}
        />
      ) : isError ? (
        <ErrorState message="The doctors didn't load." onRetry={() => refetch()} />
      ) : (
        <ActivityIndicator size="large" color={colors.teal[700]} style={{ marginVertical: 48 }} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  doctor:  { paddingHorizontal: 20, paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: colors.teal[200] },
  name:    { fontSize: 20, fontFamily: "Inter_600SemiBold", color: colors.teal[900] },
  line:    { fontSize: 15, lineHeight: 21, fontFamily: "Inter_400Regular", color: colors.teal[900], marginTop: 8 },
  blocked: { fontSize: 15, fontFamily: "Inter_600SemiBold", color: colors.teal.muted, marginTop: 14 },
});
