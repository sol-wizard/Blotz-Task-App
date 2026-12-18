import { BadgeAchievementModal } from "@/feature/badge/components/badge-achievement-modal";
import { useBadgeQueueStore } from "@/feature/badge/hooks/useBadgeQueueStore";
import { BreakdownJobsWatcher } from "@/feature/task-details/components/breakdown-jobs-watcher";
import { useTrackActiveUser5s } from "@/feature/auth/analytics/useTrackActiveUser5s";
import { FireworkOverlays } from "@/feature/firework-animation/components/firework-overlay";
import { FireworkProvider } from "@/feature/firework-animation/hooks/useFirework";
import { ScreenshotFeedbackCard } from "@/feature/settings/components/screenshot-feedback-card";
import { useLanguageInit } from "@/shared/hooks/useLanguageInit";
import { usePushNotificationSetup } from "@/shared/hooks/usePushNotificationSetup";
import { useReviewReminderSync } from "@/feature/review/hooks/useReviewReminderSync";
import { useRecordAppOpen } from "@/shared/hooks/useRecordAppOpen";
import { useSyncTodayTasksWidget } from "@/feature/widget/hooks/useSyncTodayTasksWidget";
import { usePrefetchTodayScreen } from "@/feature/calendar/hooks/usePrefetchTodayScreen";
import { analytics } from "@/shared/services/analytics";
import { Stack } from "expo-router";
import { useAuth0 } from "react-native-auth0";
import { useEffect } from "react";
import { View } from "react-native";

export default function ProtectedLayout() {
  const { user, getCredentials } = useAuth0();

  useEffect(() => {
    if (user?.sub) {
      analytics.identifyUser(user.sub, { email: user.email, name: user.name });
    } else {
      // useAuth0().user is null on app restart even when a valid session exists.
      // getCredentials() restores the Auth0 session into context, which repopulates `user`
      // and triggers this effect to re-run with the real user data.
      // A failure here must not sign the user out: the API's 401 path decides that.
      getCredentials().catch(() => {});
    }
  }, [user?.sub]);

  useLanguageInit();
  useTrackActiveUser5s();
  useRecordAppOpen();
  usePrefetchTodayScreen();
  useSyncTodayTasksWidget();
  usePushNotificationSetup();
  const badgeQueue = useBadgeQueueStore((state) => state.queue);
  const dismissBadge = useBadgeQueueStore((state) => state.dismiss);
  useReviewReminderSync();

  return (
    <FireworkProvider>
      <View className="flex-1">
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="onboarding" options={{ headerShown: false }} />

          <Stack.Screen name="task-details" options={{ headerShown: false }} />

          <Stack.Screen name="ddl" options={{ headerShown: false }} />

          <Stack.Screen
            name="task-edit"
            options={{
              headerShown: false,
            }}
          />
          <Stack.Screen
            name="task-create"
            options={{
              headerShown: true,
              headerShadowVisible: false,
              headerTitle: "",
              headerBackVisible: true,
              headerTintColor: "#000000",
              headerBackButtonDisplayMode: "minimal",
              headerStyle: {
                backgroundColor: "white",
              },
            }}
          />
          <Stack.Screen
            name="note-editor"
            options={{
              headerShown: false,
            }}
          />

          <Stack.Screen name="gashapon-machine" options={{ headerShown: false }} />
          <Stack.Screen
            name="ai-task-sheet"
            options={{
              headerShown: false,
              presentation: "transparentModal",
              animation: "fade",
              contentStyle: { backgroundColor: "rgba(0,0,0,0.4)" },
              gestureEnabled: false,
              fullScreenGestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="monthly-calendar"
            options={{ headerShown: false, gestureEnabled: false }}
          />
          <Stack.Screen name="pomodoro-focus" options={{ headerShown: false }} />
          <Stack.Screen name="ai-home" options={{ headerShown: false }} />
          <Stack.Screen name="badge-wall" options={{ headerShown: false }} />
          <Stack.Screen name="badge-details" options={{ headerShown: false }} />
          <Stack.Screen name="feedback" options={{ headerShown: false }} />
          <Stack.Screen
            name="error-feedback"
            options={{ headerShown: false, presentation: "modal" }}
          />
        </Stack>

        <FireworkOverlays />
        <BadgeAchievementModal badge={badgeQueue[0]} onDismiss={dismissBadge} />
        <ScreenshotFeedbackCard />
        <BreakdownJobsWatcher />
      </View>
    </FireworkProvider>
  );
}
