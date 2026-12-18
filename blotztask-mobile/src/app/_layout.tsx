import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";
import "@/i18n"; // Initialize i18n
/* eslint-disable camelcase */
import { useFonts } from "@expo-google-fonts/baloo-2/useFonts";
import { Baloo2_400Regular } from "@expo-google-fonts/baloo-2/400Regular";
import { Baloo2_600SemiBold } from "@expo-google-fonts/baloo-2/600SemiBold";
import { Baloo2_700Bold } from "@expo-google-fonts/baloo-2/700Bold";
import { Baloo2_800ExtraBold } from "@expo-google-fonts/baloo-2/800ExtraBold";
import { Inter_300Light } from "@expo-google-fonts/inter/300Light";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
/* eslint-enable camelcase */
import { Stack } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { PostHogProvider } from "posthog-react-native";
import "../../global.css";
import { Auth0Provider } from "react-native-auth0";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/shared/util/queryClient";
import * as Sentry from "@sentry/react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";
import Toast from "react-native-toast-message";
import { toastConfig } from "@/shared/components/toast-config";
import { useAuth } from "@/shared/hooks/useAuth";
import { prefetchVersionPolicy, useForcedUpdateRedirect } from "@/shared/hooks/useUpdateCheck";
import posthog from "@/shared/constants/posthog-client";
import { analytics } from "@/shared/services/analytics";
import "@/shared/util/typography";
import { CrashScreen } from "@/shared/components/crash-screen";

Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: process.env.EXPO_PUBLIC_APP_ENV,
  enabled: process.env.EXPO_PUBLIC_APP_ENV !== "development",
  sendDefaultPii: true,
  enableNative: true,
  tracesSampleRate: 0.4,
  // The free plan has 50 replays a month, so keep them for errors in the live app.
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: process.env.EXPO_PUBLIC_APP_ENV === "production" ? 1 : 0,
  enableAutoSessionTracking: true,
  integrations: [Sentry.mobileReplayIntegration(), Sentry.feedbackIntegration()],
});

analytics.syncSentryIdentityOnLaunch();
prefetchVersionPolicy(queryClient);

function RootLayout() {
  const domain = process.env.EXPO_PUBLIC_AUTH0_DOMAIN!;
  const clientId = process.env.EXPO_PUBLIC_AUTH0_CLIENT_ID!;

  /* eslint-disable camelcase */
  useFonts({
    BalooThin: Baloo2_400Regular,
    BalooRegular: Baloo2_600SemiBold,
    BalooBold: Baloo2_700Bold,
    BalooExtraBold: Baloo2_800ExtraBold,
    InterThin: Inter_300Light,
    InterBold: Inter_700Bold,
  });

  return (
    <Sentry.ErrorBoundary
      fallback={<CrashScreen />}
      onError={(error, componentStack) => console.error(error, componentStack)}
    >
      <Auth0Provider domain={domain} clientId={clientId}>
        <PostHogProvider client={posthog} autocapture={false}>
          <GestureHandlerRootView className="flex-1">
            <QueryClientProvider client={queryClient}>
              <SafeAreaProvider>
                <KeyboardProvider>
                  <RootStack />
                  <Toast config={toastConfig} position="bottom" bottomOffset={220} />
                </KeyboardProvider>
              </SafeAreaProvider>
            </QueryClientProvider>
          </GestureHandlerRootView>
        </PostHogProvider>
      </Auth0Provider>
    </Sentry.ErrorBoundary>
  );
}

export default Sentry.wrap(RootLayout);

function RootStack() {
  const { isAuthenticated } = useAuth();
  useForcedUpdateRedirect();

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="update-required" />

      <Stack.Protected guard={!isAuthenticated}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      </Stack.Protected>

      <Stack.Protected guard={isAuthenticated}>
        <Stack.Screen name="(protected)" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}
