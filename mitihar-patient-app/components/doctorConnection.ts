// The patient's doctor and their latest request, shared by the doctor and notification screens.
import { useQuery } from "@tanstack/react-query";
import { QUERY_KEYS } from "../lib/queryKeys";
import { getRequestStatus, listDoctors, type PublicDoctor } from "../services/profile";
import { useAuthStore } from "../store/useAuthStore";
import type { RequestStatusResponse } from "../types";

/** What the server really sends; the shared type lists only `status`. */
export type DoctorRequest = RequestStatusResponse & {
  doctor_id?: number;
  rejection_note?: string | null;
  requested_at?: string;
  responded_at?: string | null;
};

export const httpStatus = (e: unknown): number | undefined => (e as any)?.response?.status;

export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

/** The latest request. With `poll`, checked every 30 seconds until the doctor accepts. */
export function useDoctorRequest(poll = false) {
  const profile = useAuthStore(st => st.profile);
  return useQuery<DoctorRequest>({
    queryKey: QUERY_KEYS.REQUEST_STATUS,
    queryFn: getRequestStatus,
    enabled: !!profile,
    refetchInterval: (q) =>
      !poll || q.state.data?.status === "accepted" || profile?.subscription_status === "active" ? false : 30_000,
    refetchIntervalInBackground: false,
  });
}

/** The profile has only the doctor's id, so look the doctor up in the public list. */
export function useDoctor(id?: number | null): PublicDoctor | undefined {
  const { data } = useQuery({
    queryKey: QUERY_KEYS.DOCTORS(),
    queryFn: () => listDoctors(),
    staleTime: 5 * 60 * 1000,
    enabled: !!id,
  });
  return data?.find(d => d.id === id);
}

export const doctorPlace = (d: PublicDoctor) => [d.clinic_name, d.city, d.state].filter(Boolean).join(", ");

export function doctorRecord(d: PublicDoctor): string {
  const years = d.experience_years ? `${d.experience_years} ${d.experience_years === 1 ? "year" : "years"} of experience` : "";
  const rating = d.rating
    ? `rated ${Number(d.rating).toFixed(1)} of 5${d.review_count > 0 ? ` by ${d.review_count} ${d.review_count === 1 ? "patient" : "patients"}` : ""}`
    : "";
  const text = [years, rating].filter(Boolean).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
