import * as Sentry from "@sentry/react-native";
import { fetch } from "expo/fetch";
import { router } from "expo-router";
import { Platform } from "react-native";

import i18n from "@/i18n";
import { API_CONFIG } from "@/shared/services/api/config";
import { type RefreshFailure } from "@/shared/services/api/refresh-failure";
import { resolveRefreshFailure } from "@/shared/services/api/refresh-failure-overrides";
import {
  clearTokens,
  describeRefreshFailure,
  forceRefreshAuthToken,
  getAuthToken,
  reportRefreshFailure,
} from "@/shared/services/api/token-manager";
import { queryClient } from "@/shared/util/queryClient";
import { showErrorToast } from "@/shared/util/show-error-toast";
import { AUTH_QUERY_KEY } from "@/shared/hooks/useAuth";
import { ConversationSnapshotDto } from "../models/ai-coach-dto";
import { CoachStreamEvent, createCoachStreamParser } from "../models/coach-stream";
import { coachModelForRequest } from "./coach-model-override";

/** "followup" marks a tapped suggestion; the server records it for usage metrics. */
export type MessageSource = "followup";

/* eslint-disable camelcase */
async function reportSessionCleared(
  failure: RefreshFailure | undefined,
  body: string | undefined,
  retryBody: string | undefined,
) {
  // No failure: the refresh worked and the stream still answered 401 with the new token.
  // That second 401's body says why the fresh token was rejected too.
  const { tags, extra } = failure
    ? await describeRefreshFailure(failure, "retry_401")
    : {
        tags: {
          failure_reason: "retry_still_401",
          failure_action: "sign_out",
          entry_point: "retry_401",
          platform: Platform.OS,
        },
        extra: { retry_body: retryBody },
      };

  Sentry.captureMessage("session_cleared_after_401", {
    level: "warning",
    tags,
    extra: { ...extra, url: "/ai-coach/conversations/:id/messages/stream", status: 401, body },
  });
}
/* eslint-enable camelcase */

class CoachStreamError extends Error {
  constructor(public response: { status: number; data: unknown }) {
    super("Coach stream request failed");
  }
}

export async function streamCoachMessage(
  conversationId: string,
  content: string,
  expectedVersion: number,
  messageId: string,
  onEvent: (event: CoachStreamEvent) => void,
  signal: AbortSignal,
  source?: MessageSource,
): Promise<ConversationSnapshotDto> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) controller.abort();
  let timer: ReturnType<typeof setTimeout>;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(abort, 45000);
  };
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    touch();
    if (!API_CONFIG.baseURL) throw new Error("API base URL is missing");
    const url = `${API_CONFIG.baseURL.replace(/\/$/, "")}/ai-coach/conversations/${conversationId}/messages/stream`;
    const body = JSON.stringify({ messageId, content, expectedVersion, source, model: await coachModelForRequest(),
      timeZoneId: Intl.DateTimeFormat().resolvedOptions().timeZone });
    const request = (token: string | null) => fetch(url, {
      method: "POST", body, signal: controller.signal,
      headers: { "Content-Type": "application/json", Accept: "text/event-stream",
        "X-Ai-Coach-Protocol": "6", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    let response = await request(await getAuthToken());
    if (response.status === 401) {
      const rejectedBody = await response.text().catch(() => undefined);
      // Same rule as the API client: only a refresh token Auth0 rejected ends the session.
      // A refresh that failed for a network or server reason keeps it and fails this send.
      let token: string | null = null;
      let refreshFailure: RefreshFailure | undefined;
      try {
        token = await forceRefreshAuthToken();
      } catch (error) {
        refreshFailure = resolveRefreshFailure(error);
        if (refreshFailure.action === "keep") {
          if (queryClient.getQueryData(AUTH_QUERY_KEY) === true) {
            reportRefreshFailure(refreshFailure, "retry_401").catch(() => {});
          }
          throw error;
        }
      }
      if (token) response = await request(token);
      if (!token || response.status === 401) {
        // Read the body before the auth check, so no other request can sign the user out in between,
        // and before the `finally` below aborts the request.
        const retryBody = token ? await response.text().catch(() => undefined) : undefined;
        // Like the API client: an unexpected sign-out gets a toast and one Sentry record.
        if (queryClient.getQueryData(AUTH_QUERY_KEY) === true) {
          reportSessionCleared(refreshFailure, rejectedBody, retryBody).catch(() => {});
          // No 「反馈」: the user is sent to sign-in next, where the feedback screen can't open.
          showErrorToast(i18n.t("errors.sessionExpired"), { showFeedback: false });
        }
        clearTokens().catch(() => {});
        // Flip at once: a parallel 401 in the API client must find the session already gone.
        queryClient.setQueryData(AUTH_QUERY_KEY, false);
        router.replace("/(auth)/signin");
        throw new Error("Authentication required");
      }
    }
    if (!response.ok) {
      const data: unknown = await response.json();
      throw new CoachStreamError({ status: response.status, data });
    }
    if (!response.headers.get("content-type")?.includes("text/event-stream") || !response.body)
      throw new Error("Expected coach event stream");

    let terminal: ConversationSnapshotDto | undefined;
    let ended = false;
    const parse = createCoachStreamParser(messageId, (event) => {
      if (ended) throw new Error("Event after coach turn finished");
      onEvent(event);
      if (event.type === "turn.completed" || event.type === "turn.failed") {
        terminal = event.payload.conversationSnapshot;
        ended = true;
      }
    });
    reader = response.body.getReader();
    const decoder = new TextDecoder();
    while (!ended) {
      const { value, done } = await reader.read();
      touch();
      if (done) {
        parse(decoder.decode());
        break;
      }
      parse(decoder.decode(value, { stream: true }));
    }
    if (!terminal) throw new Error("Coach stream ended before a saved result arrived");
    return terminal;
  } finally {
    clearTimeout(timer!);
    signal.removeEventListener("abort", abort);
    // Do not keep a response or idle timer alive after navigation or a malformed stream.
    controller.abort();
    if (reader) {
      try { await reader.cancel(); } catch { /* Already disconnected. */ }
      reader.releaseLock();
    }
  }
}
