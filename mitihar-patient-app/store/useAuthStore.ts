import { create } from "zustand";
import * as Sentry from "@sentry/react-native";
import { storage } from "../lib/storage";
import { queryClient } from "../lib/queryClient";
import axiosInstance, { SECURE_KEYS } from "../lib/axios";
import type { PatientProfile } from "../types";
import { getMyProfile } from "../services/profile";
import { useBiometricStore } from "./useBiometricStore";
import { useOnboardingStore } from "./useOnboardingStore";
import { useProgressStore } from "./useProgressStore";

/** A doctor's code typed at registration, used once sign-up is finished. */
export const PENDING_CODE_KEY = "mityahar_pending_doctor_code";

interface AuthState {
  // ── State ──────────────────────────────────────────────────────────────
  isAuthenticated: boolean;
  profile: PatientProfile | null;
  isLoading: boolean;
  /** The app opened with a saved sign-in but couldn't reach the server to check it. */
  startupFailed: boolean;

  // ── Actions ────────────────────────────────────────────────────────────

  /**
   * REGISTRATION PATH ONLY.
   * Persists tokens and flips isAuthenticated.
   * Intentionally does NOT set profile — AuthGate sees profile===null and
   * routes to onboarding, which is exactly right for a brand-new user.
   */
  setTokens: (accessToken: string, refreshToken: string) => Promise<void>;

  /**
   * LOGIN PATH.
   * Persists tokens + sets profile in ONE atomic Zustand commit.
   * AuthGate's useEffect always reads isAuthenticated and profile together,
   * so there is no window where it sees isAuthenticated=true but profile=null
   * and incorrectly sends a returning user to onboarding.
   */
  loginSuccess: (
    accessToken: string,
    refreshToken: string,
    profile: PatientProfile,
  ) => void;

  updateAccessToken: (accessToken: string) => Promise<void>;
  setProfile: (profile: PatientProfile) => void;
  logout: () => Promise<void>;
  /** Forgets everything about this patient on the phone. Every way of signing out ends here. */
  clearSession: () => Promise<void>;

  /**
   * Called once on app mount.
   * Loads token; if valid, also fetches /users/me so AuthGate can route
   * correctly on a cold start — no flash-of-wrong-screen.
   */
  bootstrap: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  isAuthenticated: false,
  profile: null,
  isLoading: true,
  startupFailed: false,

  setTokens: async (accessToken, refreshToken) => {
    await storage.setItemAsync(SECURE_KEYS.ACCESS_TOKEN, accessToken);
    await storage.setItemAsync(SECURE_KEYS.REFRESH_TOKEN, refreshToken);
    set({ isAuthenticated: true });
  },

  loginSuccess: (accessToken, refreshToken, profile) => {
    // Fire-and-forget storage writes — UI never needs to await them
    storage.setItemAsync(SECURE_KEYS.ACCESS_TOKEN, accessToken);
    storage.setItemAsync(SECURE_KEYS.REFRESH_TOKEN, refreshToken);
    // Single commit — AuthGate always sees both fields in one render
    set({ isAuthenticated: true, profile });
  },

  updateAccessToken: async (accessToken) => {
    await storage.setItemAsync(SECURE_KEYS.ACCESS_TOKEN, accessToken);
  },

  setProfile: (profile) => set({ profile }),

  logout: async () => {
    try {
      await axiosInstance.post('/auth/register-fcm-token', { fcm_token: null }, { timeout: 5000 });
    } catch (e) {
      Sentry.captureException(e);
    }
    // Cancel the refresh token on the server so a copy of it stops working. Best effort:
    // the app signs out locally either way (offline, server down).
    try {
      const refreshToken = await storage.getItemAsync(SECURE_KEYS.REFRESH_TOKEN);
      if (refreshToken) await axiosInstance.post('/auth/logout', { refresh_token: refreshToken }, { timeout: 5000 });
    } catch (e) {
      Sentry.captureException(e);
    }
    await get().clearSession();
  },

  clearSession: async () => {
    await storage.deleteItemAsync(SECURE_KEYS.ACCESS_TOKEN);
    await storage.deleteItemAsync(SECURE_KEYS.REFRESH_TOKEN);
    await storage.deleteItemAsync(PENDING_CODE_KEY);
    await storage.deleteItemAsync("mityahar_biometric_enabled");
    useBiometricStore.setState({ enabled: false });
    useOnboardingStore.getState().reset();
    useProgressStore.getState().reset();
    set({ isAuthenticated: false, profile: null, startupFailed: false });
    queryClient.clear();
  },

  bootstrap: async () => {
    set({ isLoading: true, startupFailed: false });
    try {
      const token = await storage.getItemAsync(SECURE_KEYS.ACCESS_TOKEN);
      if (!token) {
        set({ isAuthenticated: false, isLoading: false });
        return;
      }
      // Pre-load profile so AuthGate has full state on the very first render
      const profile = await getMyProfile();
      set({ isAuthenticated: true, profile, isLoading: false });
    } catch (e: any) {
      const status = e?.response?.status;
      if (status === 401 || status === 403 || status === 404) {
        await get().clearSession().catch(() => {});
        set({ isLoading: false });
      } else {
        // No connection or a server problem: still signed in, so offer to try again.
        set({ isAuthenticated: false, isLoading: false, startupFailed: true });
      }
    }
  },
}));
