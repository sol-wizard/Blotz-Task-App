import { focusManager, MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { AppState } from "react-native";
import { AxiosError, isAxiosError } from "axios";
import NetInfo from "@react-native-community/netinfo";
import { showErrorToast } from "@/shared/util/show-error-toast";
import * as Sentry from "@sentry/react-native";
import i18n from "@/i18n";
import { isSessionKeptError } from "@/shared/services/api/refresh-failure";

// TanStack's default focus listener uses browser `window` events, which React Native doesn't have,
// so `refetchOnWindowFocus` never fired. Coming back to the app is "focus" here.
focusManager.setEventListener((handleFocus) => {
  const subscription = AppState.addEventListener("change", (state) => {
    handleFocus(state === "active");
  });
  return () => subscription.remove();
});

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: async (error, query) => {
      if (isAxiosError(error) && error.response?.status === 401) {
        return;
      }
      if (query.meta?.silent) return;

      if (__DEV__) console.error("[Query Error]", error);
      const sentryEventId = reportToSentry(error, "query");
      // A background reload (e.g. coming back to the app offline) that never reached the API
      // leaves the list the user already sees, so a "network error" toast would only be noise.
      // This assumes every refetch of a query that already has data is a background one. If a
      // user-triggered refresh is added (pull-to-refresh, a retry button), revisit this: an
      // offline attempt there would otherwise give the user no feedback.
      if (isAxiosError(error) && !error.response && query.state.data !== undefined) return;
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
      // DELETE is idempotent: a 404 on a delete the mutation flags means the item was already
      // removed (on another device, or a double tap). The mutation refreshes its list in onSettled.
      if (mutation.meta?.notFoundIsDone && isNotFoundError(error)) return;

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

export function isNotFoundError(error: unknown): boolean {
  return isAxiosError(error) && error.response?.status === 404;
}

async function isDeviceOffline(error: unknown): Promise<boolean> {
  if (!isAxiosError(error) || error.response) return false;
  const state = await NetInfo.fetch();
  return state.isConnected === false || state.isInternetReachable === false;
}

// A kept-session failure is already reported once as `token_refresh_failed`; reporting it
// again here would add one event per failed request. Returns the event id for the toast's 「反馈」.
function reportToSentry(error: unknown, source: "query" | "mutation"): string | undefined {
  if (isSessionKeptError(error)) return undefined;
  if (isAxiosError(error) && !error.response) {
    reportApiUnreachable(error, source);
    return undefined;
  }
  return Sentry.captureException(error, { tags: { source } });
}

/**
 * No response means the phone never reached the API: offline, a weak or filtered network,
 * DNS, or a request cut off when the app went to the background. Sent as one exception per
 * failed request, it was the top Sentry issue ("Network Error") while pointing at no code.
 * One message per endpoint and window still shows an endpoint that stops answering, and
 * `error_code` tells a timeout (`ECONNABORTED`) from a connection that failed (`ERR_NETWORK`).
 */
const UNREACHABLE_REPORT_WINDOW_MS = 5 * 60 * 1000;
const lastUnreachableReportAt = new Map<string, number>();

/* eslint-disable camelcase */
function reportApiUnreachable(error: AxiosError, source: "query" | "mutation") {
  // Numeric ids and GUIDs (AI coach conversations) become `:param`, so one endpoint is one window.
  const path = (error.config?.url ?? "unknown")
    .split("?")[0]
    .replace(
      /\/(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?=\/|$)/gi,
      "/:param",
    );
  const endpoint = `${error.config?.method?.toUpperCase() ?? "UNKNOWN"} ${path}`;
  const now = Date.now();
  if (now - (lastUnreachableReportAt.get(endpoint) ?? 0) < UNREACHABLE_REPORT_WINDOW_MS) return;
  lastUnreachableReportAt.set(endpoint, now);

  Sentry.captureMessage("api_unreachable", {
    level: "warning",
    tags: { endpoint, error_code: error.code ?? "unknown", source },
    extra: { message: error.message, timeout_ms: error.config?.timeout },
  });
}
/* eslint-enable camelcase */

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
