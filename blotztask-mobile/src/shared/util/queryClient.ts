import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import NetInfo from "@react-native-community/netinfo";
import { showErrorToast } from "@/shared/util/show-error-toast";
import * as Sentry from "@sentry/react-native";
import i18n from "@/i18n";
import { isSessionKeptError } from "@/shared/services/api/refresh-failure";

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: async (error, query) => {
      if (isAxiosError(error) && error.response?.status === 401) {
        return;
      }
      if (query.meta?.silent) return;

      if (__DEV__) console.error("[Query Error]", error);
      const sentryEventId = reportToSentry(error, "query");
      const isOffline = await isDeviceOffline(error);

      showErrorToast(getErrorMessage(error), {
        sentryEventId,
        showFeedback: !isOffline,
      });
    },
  }),
  mutationCache: new MutationCache({
    onError: async (error, _variables, _context, mutation) => {
      if (isAxiosError(error) && error.response?.status === 401) {
        return;
      }
      if (mutation.meta?.silent) return;

      if (__DEV__) console.error("[Mutation Error]", error);
      const sentryEventId = reportToSentry(error, "mutation");
      const isOffline = await isDeviceOffline(error);

      showErrorToast(getErrorMessage(error, mutation.meta), {
        sentryEventId,
        showFeedback: !isOffline,
      });
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: Infinity,
      gcTime: 5 * 60 * 1000,
      retry: (failureCount, error) => {
        // Each retry would force another token refresh against a server that just failed.
        if (isSessionKeptError(error)) return false;
        const status = isAxiosError(error) ? error.response?.status : undefined;
        if (status && status < 500) {
          return false;
        }
        return failureCount < 2;
      },
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
      refetchOnReconnect: true,
      refetchOnWindowFocus: true,
      networkMode: "online",
    },
    mutations: {
      retry: 0,
      networkMode: "online",
    },
  },
});

// The phone itself is offline, so 「反馈」 is left out (it could not be sent either). Only a request
// that got no response can be an offline failure; the device's own network state then tells it apart
// from a server that is down, where the user still has a real problem to report.
// `isInternetReachable` is null until the first check finishes, which counts as online.
async function isDeviceOffline(error: unknown): Promise<boolean> {
  if (!isAxiosError(error) || error.response) return false;
  const state = await NetInfo.fetch();
  return state.isConnected === false || state.isInternetReachable === false;
}

// A kept-session failure is already reported once as `token_refresh_failed`; reporting it
// again here would add one event per failed request. Returns the event id for the toast's 「反馈」.
function reportToSentry(error: unknown, source: "query" | "mutation"): string | undefined {
  if (isSessionKeptError(error)) return undefined;
  return Sentry.captureException(error, { tags: { source } });
}

function getErrorMessage(error: unknown, meta?: Record<string, unknown>): string {
  if (isAxiosError(error)) {
    const status = error.response?.status;
    if (!error.response) return i18n.t("errors.network");
    if (status && status >= 500) return i18n.t("errors.server");
    const errorMap = meta?.errorMap as Record<number, string> | undefined;
    if (status && errorMap?.[status]) {
      return i18n.t(errorMap[status]);
    }
    if (status === 400 || status === 422) return i18n.t("errors.validation");
    return i18n.t("errors.default");
  }
  return i18n.t("errors.default");
}
