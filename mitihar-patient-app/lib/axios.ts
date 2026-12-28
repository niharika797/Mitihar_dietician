import axios, { AxiosRequestConfig, InternalAxiosRequestConfig } from "axios";
import { storage } from "./storage";
import { useRateLimitStore } from "../store/useRateLimitStore";

// ─── Keys used for SecureStore ─────────────────────────────────────────────
export const SECURE_KEYS = {
  ACCESS_TOKEN: "mitihar_access_token",
  REFRESH_TOKEN: "mitihar_refresh_token",
} as const;

// ─── Axios instance ────────────────────────────────────────────────────────
const api = axios.create({
  baseURL: process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:8001/api/v1", // Audit C-1: fallback corrected to port 8001
  // Default timeout for most requests. The onboarding endpoint returns
  // immediately now (plan generation is backgrounded), but 30 s gives
  // headroom for any future slow responses without hammering the user.
  timeout: 30000,
  headers: { "Content-Type": "application/json" },
});

// ─── 401 silent-refresh queue ─────────────────────────────────────────────
let isRefreshing = false;
let failedQueue: {
  resolve: (token: string) => void;
  reject: (err: unknown) => void;
}[] = [];

function processQueue(error: unknown, token: string | null) {
  failedQueue.forEach((p) => (error ? p.reject(error) : p.resolve(token!)));
  failedQueue = [];
}

// ─── Request interceptor — attach Bearer token ─────────────────────────────
api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = await storage.getItemAsync(SECURE_KEYS.ACCESS_TOKEN);
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// ─── Response interceptor — 401 → silent refresh ──────────────────────────
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest: AxiosRequestConfig & { _retry?: boolean } =
      error.config ?? {};

    // Server-side rate limit: the answer carries a ready-made message with the wait time.
    // Show the "take a break" pop-up once; screens skip their own error toast for a 429.
    // Background calls the patient did not start pass { silent429: true } and get no pop-up.
    if (error.response?.status === 429) {
      if (!(error.config as { silent429?: boolean } | undefined)?.silent429) {
        const detail = error.response.data?.detail;
        useRateLimitStore.getState().show(typeof detail === "string" ? detail : undefined);
      }
      return Promise.reject(error);
    }

    // The access token says whether the subscription is active, so it can be up to 15 minutes behind
    // the profile. Refresh it once; if the answer stays 402, the profile was the old one.
    if (error.response?.status === 402) {
      const { useAuthStore } = await import("../store/useAuthStore");
      const { profile, setProfile } = useAuthStore.getState();
      if (profile?.subscription_status !== "active") return Promise.reject(error);
      if (originalRequest._retry) setProfile({ ...profile, subscription_status: "inactive" });
    } else if (error.response?.status !== 401) {
      return Promise.reject(error);
    }

    if (originalRequest._retry) return Promise.reject(error);
    originalRequest._retry = true;

    if (isRefreshing) {
      // Queue this request until the refresh completes
      return new Promise<string>((resolve, reject) => {
        failedQueue.push({ resolve, reject });
      })
        .then((token) => {
          if (originalRequest.headers) {
            (originalRequest.headers as Record<string, string>).Authorization =
              `Bearer ${token}`;
          }
          return api(originalRequest);
        })
        .catch(Promise.reject.bind(Promise));
    }

    isRefreshing = true;

    try {
      const refreshToken = await storage.getItemAsync(
        SECURE_KEYS.REFRESH_TOKEN
      );
      if (!refreshToken) throw error; // a wrong password at login ends here

      const { data } = await axios.post(
        `${process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:8001/api/v1"}/auth/refresh`, // Audit C-1
        { refresh_token: refreshToken },
        { timeout: 30000 }
      );

      const newAccessToken: string = data.access_token;
      await storage.setItemAsync(SECURE_KEYS.ACCESS_TOKEN, newAccessToken);
      // Backend rotates the refresh token on every refresh (auth.py returns
      // refresh_token in the body for mobile clients) — persist it or the old
      // one dies after 7 days and the user is force-logged-out.
      if (data.refresh_token) {
        await storage.setItemAsync(SECURE_KEYS.REFRESH_TOKEN, data.refresh_token);
      }

      processQueue(null, newAccessToken);
      if (originalRequest.headers) {
        (originalRequest.headers as Record<string, string>).Authorization =
          `Bearer ${newAccessToken}`;
      }
      return api(originalRequest);
    } catch (refreshError) {
      processQueue(refreshError, null);
      // Sign out only when the server refuses the sign-in, not when it can't be reached.
      // AuthGate (the app's single navigator) then shows the login screen.
      const status = (refreshError as any)?.response?.status;
      if (status === 401 || status === 403) {
        // Dynamic import — useAuthStore imports this module, static would cycle.
        const { useAuthStore } = await import("../store/useAuthStore");
        await useAuthStore.getState().clearSession();
      }
      return Promise.reject(refreshError);
    } finally {
      isRefreshing = false;
    }
  }
);

export default api;
