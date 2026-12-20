/* eslint-disable camelcase */
import { useEffect, useRef, useState } from "react";
import * as signalR from "@microsoft/signalr";
import { File as ExpoFile } from "expo-file-system";
import { signalRService } from "@/feature/ai-task-generate/services/ai-task-generator-signalr-service";
import {
  AiGenerationErrorDTO,
  AiNoteDTO,
  AiResultMessageDTO,
  ExtractedRecurringTaskDTO,
  ExtractedTaskDTO,
} from "../models/ai-result-message-dto";
import { useTranslation } from "react-i18next";
import { showErrorToast } from "@/shared/util/show-error-toast";
import type { AiTaskGenerationTurn, AiTaskInputMode } from "@/shared/constants/posthog-events";
import { analytics } from "@/shared/services/analytics";
import { waitUntilConnected } from "../utils/wait-until-connected";

// How long a message waits for the connection before we tell the user it was not sent.
const CONNECT_WAIT_MS = 10_000;
const START_RETRY_DELAY_MS = 3_000;
// Most connections are ready sooner than this, so the "Connecting…" hint does not flash.
const CONNECTING_HINT_DELAY_MS = 1_000;

const ERROR_CODE_TO_I18N_KEY: Record<string, string> = {
  TranscriptionFailed: "errors.transcriptionFailed",
  EmptyAudio: "errors.emptyAudio",
  TokenLimited: "errors.tokenLimited",
  BlockedByContentFilter: "errors.contentFilter",
  Canceled: "errors.canceled",
  QuotaExceeded: "errors.quotaExceeded",
};

// Errors that are not bugs (a limit, no speech, a filtered or canceled request), so they get no
// 「反馈」 button: feedback sent from them would only add rows to the Lark table that need no action.
const NO_FEEDBACK_ERROR_CODES = [
  "QuotaExceeded",
  "TokenLimited",
  "EmptyAudio",
  "Canceled",
  "BlockedByContentFilter",
];

export function useAiTaskGenerator({
  setIsAiGenerating,
}: {
  setIsAiGenerating: (v: boolean) => void;
}) {
  const { t } = useTranslation("aiTaskGenerate");
  // A ref, not state: a message that waits for the connection must see its latest value.
  const connectionRef = useRef<signalR.HubConnection | null>(null);
  // Connected once, then dropped, and automatic reconnect gave up: waiting will not help.
  const hasConnectionClosedRef = useRef(false);
  const [isConnecting, setIsConnecting] = useState(true);
  const [isConnectingSlow, setIsConnectingSlow] = useState(false);
  const [transcript, setTranscript] = useState<string | undefined>();
  const [streamedTasks, setStreamedTasks] = useState<ExtractedTaskDTO[]>([]);
  const [streamedNotes, setStreamedNotes] = useState<AiNoteDTO[]>([]);
  const [streamedRecurringTasks, setStreamedRecurringTasks] = useState<ExtractedRecurringTaskDTO[]>(
    [],
  );
  const [turns, setTurns] = useState<AiTaskGenerationTurn[]>([]);
  const requestStartedAtRef = useRef<number | null>(null);
  // Set when a voice turn's transcript arrives. Cleared at every new request, so a voice turn
  // that failed after its transcript cannot leave its time on the next turn.
  const transcriptReceivedAtRef = useRef<number | null>(null);
  const pendingInputModeRef = useRef<AiTaskInputMode | null>(null);
  const isDismissedRef = useRef(false);

  // Null while the connection is not ready to send.
  const getReadyConnection = () => {
    const connection = connectionRef.current;
    return connection?.state === signalR.HubConnectionState.Connected ? connection : null;
  };

  // Locks the inputs while it waits, so a second message cannot be sent on top of this one.
  // Null means the message cannot be sent; the user has been told, unless they closed the sheet.
  const waitForConnection = async (inputMode: AiTaskInputMode, startedAt: number) => {
    setIsAiGenerating(true);
    await waitUntilConnected(
      () => getReadyConnection() !== null,
      CONNECT_WAIT_MS,
      () => hasConnectionClosedRef.current || isDismissedRef.current,
    );
    if (isDismissedRef.current) return null;

    const connection = getReadyConnection();
    if (connection) return connection;

    setIsAiGenerating(false);
    analytics.trackAiTaskGenerationFailed({
      inputMode,
      stage: "send",
      errorCode: "NotConnected",
      durationMs: Date.now() - startedAt,
    });
    // Typed text is still in the input; a recording is gone, so the user has to say it again.
    const messageKey = inputMode === "voice" ? "errors.voiceNotSent" : "errors.textNotSent";
    // A network problem is not a bug, so it gets no 「反馈」 button.
    showErrorToast(t(messageKey), { showFeedback: false });
    return null;
  };

  const submitAudioForTranscription = async (uri: string, releasedAt: number): Promise<void> => {
    const base64 = await new ExpoFile(uri).base64();

    const connection = await waitForConnection("voice", releasedAt);
    if (!connection) return;

    setTranscript(undefined);
    requestStartedAtRef.current = releasedAt; // mic release, so the file read above counts too
    transcriptReceivedAtRef.current = null;
    pendingInputModeRef.current = "voice";

    try {
      await signalRService.invoke(connection, "TranscribeAudio", base64);
    } catch (error) {
      if (isDismissedRef.current) return;
      // Already closed by a result or error handler; the connection dropped after it.
      if (requestStartedAtRef.current === null) return;

      console.error("TranscribeAudio invocation failed:", error);
      setIsAiGenerating(false);
      const startedAt = requestStartedAtRef.current;
      requestStartedAtRef.current = null;
      pendingInputModeRef.current = null;
      analytics.trackAiTaskGenerationFailed({
        inputMode: "voice",
        // The invoke spans both steps; a transcript means the drop came during generation.
        stage: transcriptReceivedAtRef.current !== null ? "generation" : "transcription",
        errorCode: "NetworkError",
        durationMs: startedAt !== null ? Date.now() - startedAt : undefined,
      });
      showErrorToast(t("errors.default"));
    }
  };

  // onSending runs once the text can really be sent; until then the caller must keep it.
  const sendTextMessage = async (text: string, onSending: () => void) => {
    if (!text.trim()) return;

    const submittedAt = Date.now();
    const connection = await waitForConnection("text", submittedAt);
    if (!connection) return;

    onSending();
    setTranscript(undefined);
    requestStartedAtRef.current = submittedAt;
    transcriptReceivedAtRef.current = null;
    pendingInputModeRef.current = "text";

    try {
      await signalRService.invoke(connection, "SendMessage", text);
    } catch (error) {
      if (isDismissedRef.current) return;
      // Already closed by a result or error handler; the connection dropped after it.
      if (requestStartedAtRef.current === null) return;
      console.error("SendMessage invocation failed:", error);
      setIsAiGenerating(false);
      const startedAt = requestStartedAtRef.current;
      requestStartedAtRef.current = null;
      pendingInputModeRef.current = null;
      analytics.trackAiTaskGenerationFailed({
        inputMode: "text",
        stage: "send",
        errorCode: "NetworkError",
        durationMs: startedAt !== null ? Date.now() - startedAt : undefined,
      });
      showErrorToast(t("errors.default"));
    }
  };

  // Optimistic swipe-to-delete: drop the card immediately, tell the backend to remove it from its
  // draft basket, and roll the card back if the invoke fails (otherwise the next turn's snapshot
  // would resurrect it). No-op when the id is gone or the connection is down.
  const deleteDraftTask = async (id: string) => {
    const index = streamedTasks.findIndex((task) => task.id === id);
    if (index === -1) return;
    const removed = streamedTasks[index];

    setStreamedTasks((prev) => prev.filter((task) => task.id !== id));

    const connection = getReadyConnection();
    if (!connection) return;

    try {
      await signalRService.invoke(connection, "DeleteDraftTask", id);
    } catch (error) {
      console.error("DeleteDraftTask invocation failed:", error);
      setStreamedTasks((prev) => {
        const next = [...prev];
        next.splice(index, 0, removed);
        return next;
      });
      showErrorToast(t("errors.default"));
    }
  };

  const deleteDraftNote = async (id: string) => {
    const index = streamedNotes.findIndex((note) => note.id === id);
    if (index === -1) return;
    const removed = streamedNotes[index];

    setStreamedNotes((prev) => prev.filter((note) => note.id !== id));

    const connection = getReadyConnection();
    if (!connection) return;

    try {
      await signalRService.invoke(connection, "DeleteDraftNote", id);
    } catch (error) {
      console.error("DeleteDraftNote invocation failed:", error);
      setStreamedNotes((prev) => {
        const next = [...prev];
        next.splice(index, 0, removed);
        return next;
      });
      showErrorToast(t("errors.default"));
    }
  };

  const deleteDraftRecurringTask = async (id: string) => {
    const index = streamedRecurringTasks.findIndex((task) => task.id === id);
    if (index === -1) return;
    const removed = streamedRecurringTasks[index];

    setStreamedRecurringTasks((prev) => prev.filter((task) => task.id !== id));

    const connection = getReadyConnection();
    if (!connection) return;

    try {
      await signalRService.invoke(connection, "DeleteDraftRecurringTask", id);
    } catch (error) {
      console.error("DeleteDraftRecurringTask invocation failed:", error);
      setStreamedRecurringTasks((prev) => {
        const next = [...prev];
        next.splice(index, 0, removed);
        return next;
      });
      showErrorToast(t("errors.default"));
    }
  };

  const generationCompleteHandler = (result: AiResultMessageDTO) => {
    setTranscript(undefined);
    setIsAiGenerating(false);
    const startedAt = requestStartedAtRef.current;
    requestStartedAtRef.current = null;
    const inputMode = pendingInputModeRef.current;
    pendingInputModeRef.current = null;
    const inputText = result.userInput;

    if (inputMode && startedAt !== null) {
      const transcriptReceivedAt = transcriptReceivedAtRef.current;
      analytics.trackAiTaskGenerationSucceeded({
        inputMode,
        durationMs: Date.now() - startedAt,
        transcriptMs: transcriptReceivedAt !== null ? transcriptReceivedAt - startedAt : undefined,
        taskCount:
          (result.extractedTasks?.length ?? 0) +
          (result.extractedRecurringTasks?.length ?? 0) +
          (result.extractedNotes?.length ?? 0),
      });
    }

    if (inputMode && inputText) {
      setTurns((prev) => [...prev, buildTurn(prev.length + 1, inputMode, result)]);
    }

    // Sync to authoritative final list — streaming only covers CreateTask, not RemoveTask/UpdateTask
    setStreamedTasks(result.extractedTasks ?? []);
    setStreamedNotes(result.extractedNotes ?? []);
    setStreamedRecurringTasks(result.extractedRecurringTasks ?? []);
  };

  const generationErrorHandler = (error: AiGenerationErrorDTO) => {
    setTranscript(undefined);
    setIsAiGenerating(false);
    const startedAt = requestStartedAtRef.current;
    requestStartedAtRef.current = null;
    const inputMode = pendingInputModeRef.current;
    pendingInputModeRef.current = null;
    if (error.errorCode !== "QuotaExceeded" && error.errorCode !== "EmptyAudio") {
      setStreamedTasks([]);
      setStreamedNotes([]);
      setStreamedRecurringTasks([]);
    }

    analytics.trackAiTaskGenerationFailed({
      inputMode: inputMode ?? "unknown",
      stage:
        error.errorCode === "TranscriptionFailed" || error.errorCode === "EmptyAudio"
          ? "transcription"
          : "generation",
      errorCode: error.errorCode,
      durationMs: startedAt !== null ? Date.now() - startedAt : undefined,
    });

    const i18nKey = ERROR_CODE_TO_I18N_KEY[error.errorCode] ?? "errors.default";
    showErrorToast(t(i18nKey), {
      showFeedback: !NO_FEEDBACK_ERROR_CODES.includes(error.errorCode),
    });
  };

  useEffect(() => {
    let conn: signalR.HubConnection | null = null;
    let isCancelled = false;

    // withAutomaticReconnect only covers a connection that was up once; a failed first start
    // is ours to retry. Stops when the sheet closes.
    const startWithRetry = async (newConn: signalR.HubConnection) => {
      while (!isCancelled) {
        try {
          await newConn.start();
          setIsConnecting(false);
          return;
        } catch (error) {
          if (isCancelled) return;
          console.warn("Error connecting to SignalR, retrying:", error);
          await new Promise((resolve) => setTimeout(resolve, START_RETRY_DELAY_MS));
        }
      }
    };

    signalRService
      .createConnection()
      .then(async (newConn) => {
        // The sheet was closed before the connection existed, so the cleanup could not stop it.
        if (isCancelled) return;
        conn = newConn;
        conn.on("ReceiveGenerationResult", generationCompleteHandler);
        conn.on("ReceiveGenerationError", generationErrorHandler);
        conn.on("ReceiveTranscript", (text: string) => {
          transcriptReceivedAtRef.current = Date.now();
          setTranscript(text);
        });
        conn.on("ReceiveTaskExtracted", (task: ExtractedTaskDTO) => {
          if (requestStartedAtRef.current == null) return;
          setStreamedTasks((prev) => [...prev, task]);
        });
        conn.on("ReceiveNoteExtracted", (note: AiNoteDTO) => {
          if (requestStartedAtRef.current == null) return;
          setStreamedNotes((prev) => [...prev, note]);
        });
        conn.on("ReceiveRecurringTaskExtracted", (task: ExtractedRecurringTaskDTO) => {
          if (requestStartedAtRef.current == null) return;
          setStreamedRecurringTasks((prev) => [...prev, task]);
        });

        conn.onreconnecting(() => setIsConnecting(true));
        conn.onreconnected(() => setIsConnecting(false));
        conn.onclose(() => {
          hasConnectionClosedRef.current = true;
          setIsConnecting(false);
        });

        connectionRef.current = conn;
        await startWithRetry(conn);
      })
      .catch((error) => console.error("Error connecting to SignalR:", error));

    return () => {
      isCancelled = true;
      isDismissedRef.current = true;
      if (conn) {
        conn.off("ReceiveGenerationResult", generationCompleteHandler);
        conn.off("ReceiveGenerationError", generationErrorHandler);
        conn.off("ReceiveTranscript");
        conn.off("ReceiveTaskExtracted");
        conn.off("ReceiveNoteExtracted");
        conn.off("ReceiveRecurringTaskExtracted");
        conn.stop().catch((error) => console.error("Error stopping SignalR connection:", error));
      }
    };
  }, []);

  useEffect(() => {
    if (!isConnecting) return;
    const timer = setTimeout(() => setIsConnectingSlow(true), CONNECTING_HINT_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setIsConnectingSlow(false);
    };
  }, [isConnecting]);

  return {
    isConnectingHintVisible: isConnecting && isConnectingSlow,
    transcript,
    streamedTasks,
    streamedNotes,
    streamedRecurringTasks,
    turns,
    submitAudioForTranscription,
    sendTextMessage,
    deleteDraftTask,
    deleteDraftNote,
    deleteDraftRecurringTask,
  };
}

function buildTurn(
  index: number,
  inputMode: AiTaskInputMode,
  result: AiResultMessageDTO,
): AiTaskGenerationTurn {
  return {
    turn_index: index,
    input_mode: inputMode,
    user_input: result.userInput ?? "",
    generated_tasks: (result.extractedTasks ?? []).map((task) => ({
      title: task.title,
      description: task.description ?? "",
      start_time: task.start_time,
      end_time: task.end_time,
      task_label: task.task_label,
    })),
    generated_notes: (result.extractedNotes ?? []).map((note) => ({
      text: note.text,
    })),
    generated_recurring_tasks: (result.extractedRecurringTasks ?? []).map((recurring) => ({
      title: recurring.title,
      description: recurring.description ?? "",
      frequency: recurring.frequency,
      interval: recurring.interval,
      days_of_week: recurring.days_of_week,
      template_start_time: recurring.template_start_time,
      template_end_time: recurring.template_end_time,
      task_label: recurring.task_label,
    })),
  };
}
