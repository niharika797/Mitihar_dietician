import { useCallback, useState } from "react";
import * as WebBrowser from "expo-web-browser";
import * as AuthSession from "expo-auth-session";
import { discovery as googleDiscovery } from "expo-auth-session/providers/google";
import { verifyGoogleToken } from "../services/auth";
import { getMyProfile } from "../services/profile";
import { useAuthStore } from "../store/useAuthStore";
import { storage } from "./storage";
import { SECURE_KEYS } from "./axios";

// Required on web so the redirect back from Google's consent screen resolves
// the pending auth session instead of leaving the popup hanging.
WebBrowser.maybeCompleteAuthSession();

const redirectUri = AuthSession.makeRedirectUri({ scheme: "mitihar" });

function makeNonce(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

export type GoogleSignInResult =
  | { ok: true; passwordRemoved: boolean }
  | { ok: false; cancelled: true };

export function useGoogleSignIn() {
  const loginSuccess = useAuthStore(s => s.loginSuccess);
  const setTokens = useAuthStore(s => s.setTokens);
  // Must stay stable: useAuthRequest rebuilds the request and re-renders whenever extraParams change.
  const [nonce] = useState(makeNonce);

  const [, , promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? "",
      redirectUri,
      scopes: ["openid", "profile", "email"],
      responseType: AuthSession.ResponseType.IdToken,
      extraParams: { nonce },
    },
    googleDiscovery,
  );

  /** Asks Google who this is. Throws if that fails; null if the patient closed the window. */
  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID) throw new Error("Google sign-in is not configured");
    const result = await promptAsync();
    if (result.type === "cancel" || result.type === "dismiss") return null;
    if (result.type !== "success" || !result.params.id_token) throw new Error("Google sign-in failed");
    return result.params.id_token;
  }, [promptAsync]);

  // Optional: only matters for first-time signup (backend ignores it for existing
  // accounts — see GoogleTokenRequest.gdpr_consent in auth.py). Defaults to false so
  // callers with no consent UI (e.g. the login screen) can omit it safely; a screen
  // with a real checkbox (register.tsx) still passes the actual state explicitly.
  const signInWithGoogle = useCallback(async (gdprConsent: boolean = false): Promise<GoogleSignInResult> => {
    const idToken = await getIdToken();
    if (!idToken) return { ok: false, cancelled: true };

    // Only matters for first-time signup — the backend ignores it for existing accounts.
    const verify = await verifyGoogleToken(idToken, gdprConsent);

    if (verify.is_new_user) {
      // Mirrors register.tsx: no profile yet, AuthGate routes to onboarding.
      await setTokens(verify.access_token, verify.refresh_token);
    } else {
      // Mirrors login.tsx: store access token first so the axios interceptor
      // can attach it as Bearer, then fetch profile before the atomic commit.
      await storage.setItemAsync(SECURE_KEYS.ACCESS_TOKEN, verify.access_token);
      const profile = await getMyProfile();
      loginSuccess(verify.access_token, verify.refresh_token, profile);
    }

    return { ok: true, passwordRemoved: verify.password_removed };
  }, [getIdToken, loginSuccess, setTokens]);

  return { signInWithGoogle, getIdToken };
}
