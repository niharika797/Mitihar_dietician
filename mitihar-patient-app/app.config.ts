import { existsSync } from "fs";
import { ExpoConfig, ConfigContext } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Mitihar",
  slug: "mitihar-patient-app",
  version: "1.0.0",
  orientation: "portrait",
  icon: "./assets/images/icon.png",
  scheme: "mitihar",
  userInterfaceStyle: "light",
  splash: {
    image: "./assets/images/splash-icon.png",
    resizeMode: "contain",
    backgroundColor: "#ffffff",
  },
  ios: {
    supportsTablet: false,
    bundleIdentifier: "com.mitihar.patient",
    // Gitignored, as on Android below: without it the app builds with push notifications off.
    googleServicesFile:
      process.env.GOOGLE_SERVICES_PLIST ??
      (existsSync("./GoogleService-Info.plist") ? "./GoogleService-Info.plist" : undefined),
  },
  android: {
    adaptiveIcon: {
      foregroundImage: "./assets/images/adaptive-icon.png",
      backgroundColor: "#1E7C45",
    },
    package: "com.mitihar.patient",
    allowBackup: false,   // health answers must not be copied to the user's Google backup
    // The file is gitignored, so EAS builds get its path from a secret file variable.
    // Without either, the app builds but push notifications are off.
    googleServicesFile:
      process.env.GOOGLE_SERVICES_JSON ??
      (existsSync("./google-services.json") ? "./google-services.json" : undefined),
  },
  web: {
    bundler: "metro",
    output: "static",
    favicon: "./assets/images/favicon.png",
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-image",
    "expo-notifications",
    [
      "expo-build-properties",
      {
        android: { compileSdkVersion: 36, targetSdkVersion: 36, buildToolsVersion: "36.0.0" },
      },
    ],
    [
      "@sentry/react-native/expo",
      {
        // PLACEHOLDERS — set real org/project (and SENTRY_AUTH_TOKEN in EAS
        // secrets) before running an actual eas build, or source maps won't upload.
        organization: "mitihar-placeholder-org",
        project: "mitihar-patient-app",
      },
    ],
    "expo-web-browser",
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL,
    googleClientId: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID,
    eas: { projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID || "d7bbb025-4030-48bc-aa98-0b835d15f740" },
  },
});
