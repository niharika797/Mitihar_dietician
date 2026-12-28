import api from "../lib/axios";
import type { TokenResponse, GoogleVerifyResponse } from "../types";

// ── POST /auth/register ────────────────────────────────────────────────────
export interface RegisterPayload {
  email: string;
  password: string;
  name: string;
  doctor_code?: string;
  gdpr_consent: boolean;
}

export async function registerPatient(payload: RegisterPayload) {
  const { data } = await api.post("/auth/register", payload);
  // Audit W-3: backend returns { message, doctor_connected } only — no user_id field.
  // Removed user_id from cast to prevent callers from reading undefined as a number.
  return data as { message: string; doctor_connected: boolean };
}

// ── POST /auth/token (form-encoded) ───────────────────────────────────────
export async function loginPatient(email: string, password: string): Promise<TokenResponse> {
  const form = new URLSearchParams({ username: email, password });
  const { data } = await api.post("/auth/token", form.toString(), {
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  return data as TokenResponse;
}

// ── POST /auth/google/verify ───────────────────────────────────────────────
export async function verifyGoogleToken(id_token: string, gdpr_consent?: boolean): Promise<GoogleVerifyResponse> {
  // gdpr_consent is only required by the backend on first-time signup (existing accounts ignore it).
  const { data } = await api.post("/auth/google/verify", { id_token, gdpr_consent });
  return data as GoogleVerifyResponse;
}

// ── POST /auth/change-password ─────────────────────────────────────────────
// Signs out every other phone; the new tokens keep this one signed in.
export async function changePassword(current_password: string, new_password: string): Promise<TokenResponse> {
  const { data } = await api.post("/auth/change-password", { current_password, new_password });
  return data;
}
