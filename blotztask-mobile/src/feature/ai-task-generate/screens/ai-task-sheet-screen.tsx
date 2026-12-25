import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Pressable,
  Text,
  TextInput,
  useWindowDimensions,
  Keyboard,
  Platform,
} from "react-native";
import {
  KeyboardStickyView,
  useKeyboardState,
  useReanimatedKeyboardAnimation,
} from "react-native-keyboard-controller";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons/static";
import { router, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import { useTranslation } from "react-i18next";
import { AiResultList } from "../component/ai-result-list";
import { VoiceHintText } from "../component/voice-hint-text";
import { ListeningIndicator } from "../component/listening-indicator";
import { HoldToTalkPill } from "../component/hold-to-talk-pill";
import { MicPermissionHint } from "../component/mic-permission-hint";
import { useAiTaskGenerator } from "../hooks/useAiTaskGenerator";
import { useVoiceRecorder, VoiceRecordingFailure } from "../hooks/useVoiceRecorder";
import { VoiceTooQuietHint } from "@/shared/components/VoiceTooQuietHint";
import { useMicPermission } from "../hooks/useMicPermission";
import { AI_SHEET_SOURCE, type AiSheetSource } from "../models/ai-sheet-source";
import { useAllLabels } from "@/shared/hooks/useAllLabels";
import { mapExtractedTaskDTOToAiTaskDTO } from "../utils/map-extracted-to-task-dto";
import { convertAiTaskToTaskUpsertDTO } from "../utils/map-aitask-to-addtaskitem-dto";
import { mapExtractedRecurringToDTO } from "../utils/map-extracted-recurring-to-dto";
import { mapRecurringToCreateDTO } from "../utils/map-recurring-to-create-dto";
import useTaskMutations from "@/shared/hooks/useTaskMutations";
import { useNotesMutation } from "@/feature/notes/hooks/useNotesMutation";
import Toast from "react-native-toast-message";
import { useDebouncedCallback } from "use-debounce";
import { analytics } from "@/shared/services/analytics";
import { toastConfig } from "@/shared/components/toast-config";
import { useUserPreferencesQuery } from "@/feature/settings/hooks/useUserPreferencesQuery";
import { calculateAlertTime } from "@/feature/task-add-edit/util/time-convertion";
import { getTaskNotification } from "@/shared/util/get-task-notification";
import { cancelNotification } from "@/shared/util/cancel-notification";
import { convertToDateTimeOffset } from "@/shared/util/convert-to-datetimeoffset";

// Presses shorter than this are treated as accidental taps and discarded;
// anything longer is a real recording and gets uploaded.
const MIN_HOLD_MS = 300;

const trackVoiceFailure = (failure: VoiceRecordingFailure) =>
  analytics.trackAiTaskGenerationFailed({ inputMode: "voice", ...failure });

const trackMicRefused = () =>
  analytics.trackAiTaskGenerationFailed({
    inputMode: "voice",
    stage: "permission",
    errorCode: "PermissionDenied",
  });

// Same default reminder as the manual task form: 5 minutes before the start time.
const DEFAULT_ALERT_SECONDS = 300;
// Shared by the two transient captions below the sheet: the hold-longer nudge and the
// "mic is off" answer to a tap the OS will not prompt for.
const HINT_AUTO_HIDE_MS = 2500;

export default function AiTaskSheetScreen() {
  // --- Hooks ---
  const { t } = useTranslation("aiTaskGenerate");
  const { t: tOnboarding } = useTranslation("onboarding");
  // Set when the sheet is opened from the post-onboarding voice coach.
  const { source } = useLocalSearchParams<{ source?: AiSheetSource }>();
  const isFromOnboarding = source === AI_SHEET_SOURCE.ONBOARDING;
  const taskSource = isFromOnboarding ? "onboarding_ai" : "ai";
  const micPressCount = useRef(0);
  const { height } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [textInput, setTextInput] = useState("");
  // Text is the safe default: it is the only mode that works without a permission we have not
  // asked for yet. Voice is chosen below once the mic is known to be granted.
  const [inputMode, setInputMode] = useState<"voice" | "text">("text");
  const hasSubmittedAiRequest = useRef(false);
  const heldLongEnough = useRef(false);
  // Both guard the automatic switch into voice mode; see the mic permission effect below.
  const hasChosenTextMode = useRef(false);
  const wasMicGranted = useRef(false);
  const { isVisible: isKeyboardVisible } = useKeyboardState();
  const [isHoldHintVisible, setIsHoldHintVisible] = useState(false);
  const hideHoldHintLater = useDebouncedCallback(
    () => setIsHoldHintVisible(false),
    HINT_AUTO_HIDE_MS,
  );
  // Swaps the permission caption to the reason for a moment; see handleSwitchToVoice.
  const [isMicDisabledReasonVisible, setIsMicDisabledReasonVisible] = useState(false);
  const hideMicDisabledReasonLater = useDebouncedCallback(
    () => setIsMicDisabledReasonVisible(false),
    HINT_AUTO_HIDE_MS,
  );
  const micShakeX = useSharedValue(0);
  const micShakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: micShakeX.value }],
  }));

  const { height: keyboardOffset } = useReanimatedKeyboardAnimation();
  const listKeyboardPad = useAnimatedStyle(() => ({
    paddingBottom: Math.max(0, -keyboardOffset.value),
  }));

  const bottomPadding = isKeyboardVisible ? 12 : Platform.OS === "android" ? bottom + 16 : 32;

  const {
    isConnectingHintVisible,
    transcript,
    turns,
    streamedTasks,
    streamedNotes,
    streamedRecurringTasks,
    submitAudioForTranscription,
    sendTextMessage,
    deleteDraftTask,
    deleteDraftNote,
    deleteDraftRecurringTask,
  } = useAiTaskGenerator({
    setIsAiGenerating,
  });
  const { labels } = useAllLabels();
  const { isRecording, isTooQuiet, startListening, stopAndUpload, cancelListening } =
    useVoiceRecorder(submitAudioForTranscription, trackVoiceFailure);
  const {
    status: micStatus,
    isMicRefused,
    needsSettings,
    requestMic,
    openSettings,
  } = useMicPermission(trackMicRefused);
  const { addTaskAsync, isAdding, createRecurringTaskAsync, isCreatingRecurringTask } =
    useTaskMutations();
  const { createNoteAsync, isNoteCreating } = useNotesMutation();
  // Usually already cached by the home screen; if not loaded yet, tasks are saved without a reminder.
  const { userPreferences } = useUserPreferencesQuery();

  useEffect(() => {
    analytics.trackAiTaskSheetOpened();
  }, []);

  // Voice is offered only once the mic is known to be granted — including the moment the user
  // returns from Settings having just enabled it. A deliberate keyboard choice, or a message
  // already part-typed, outranks the switch.
  useEffect(() => {
    const isGranted = micStatus === "granted";
    const justGranted = isGranted && !wasMicGranted.current;
    wasMicGranted.current = isGranted;

    if (!justGranted || hasChosenTextMode.current || textInput.length > 0) return;

    Keyboard.dismiss();
    setInputMode("voice");
  }, [micStatus, textInput]);

  // --- Derived data ---
  const displayTasks = streamedTasks.map((task) =>
    mapExtractedTaskDTOToAiTaskDTO(task, labels ?? []),
  );
  const displayRecurringTasks = streamedRecurringTasks.map((task) =>
    mapExtractedRecurringToDTO(task, labels ?? []),
  );
  const displayNotes = streamedNotes;
  const hasContent =
    streamedTasks.length > 0 || streamedRecurringTasks.length > 0 || streamedNotes.length > 0;

  // A finished turn appends to `turns`; report the ones that produced something.
  const lastTurn = turns.at(-1);
  useEffect(() => {
    if (!isFromOnboarding || !lastTurn) return;
    const taskCount =
      lastTurn.generated_tasks.length +
      lastTurn.generated_recurring_tasks.length +
      lastTurn.generated_notes.length;
    if (taskCount === 0) return;
    analytics.trackOnboardingVoiceTaskGenerated({
      inputMode: lastTurn.input_mode,
      taskCount,
    });
  }, [isFromOnboarding, lastTurn]);

  // --- Handlers ---
  const handleDismiss = () => {
    // Skip analytics only for passive open-and-close sessions with no submitted AI request.
    if (!hasContent && !hasSubmittedAiRequest.current) {
      router.back();
      return;
    }

    analytics.trackAiTaskGenerationSession({
      outcome: hasContent ? "rejected" : "abandoned",
      turns,
    });
    router.back();
  };

  const handleSubmitText = async () => {
    if (!textInput.trim() || isAiGenerating) return;
    const message = textInput.trim();
    hasSubmittedAiRequest.current = true;
    Keyboard.dismiss();
    await sendTextMessage(message, () => setTextInput(""));
  };

  const handleAddAll = async () => {
    if (isAdding || isNoteCreating || isCreatingRecurringTask) return;

    const results = await Promise.allSettled([
      ...displayTasks.map(async (task) => {
        const dto = convertAiTaskToTaskUpsertDTO(task);
        const alertTime = calculateAlertTime(new Date(dto.startTime), DEFAULT_ALERT_SECONDS);
        // Null when reminders are off in Settings or the alert time has already passed.
        const notificationId = await getTaskNotification({
          mode: "create",
          upcomingNotification: userPreferences?.upcomingNotification,
          newAlertTime: alertTime,
          newTaskTitle: dto.title,
        });

        let taskId: number;
        try {
          taskId = await addTaskAsync({
            ...dto,
            notificationId,
            alertTime: notificationId && alertTime ? convertToDateTimeOffset(alertTime) : undefined,
          });
        } catch (error) {
          // Don't leave a reminder behind for a task that was never saved.
          await cancelNotification({ notificationId });
          throw error;
        }
        // Fire per successful task, not behind the all-succeed gate below, so a partial
        // failure still records the tasks that did land.
        analytics.trackTaskCreated({
          taskId,
          source: taskSource,
          isRecurring: false,
          hasDeadline: false,
        });
      }),
      ...displayRecurringTasks.map(async (task) => {
        const { recurringTaskId } = await createRecurringTaskAsync(mapRecurringToCreateDTO(task));
        analytics.trackTaskCreated({
          taskId: recurringTaskId,
          source: taskSource,
          isRecurring: true,
          hasDeadline: false,
        });
      }),
      ...displayNotes.map((n) => createNoteAsync({ text: n.text, isPersistent: false })),
    ]);

    const allSucceeded = results.every((r) => r.status === "fulfilled");

    if (allSucceeded) {
      displayNotes.forEach(() => analytics.trackNoteCreated({ source: "ai" }));
      analytics.trackAiTaskGenerationSession({ outcome: "accepted", turns });
      if (isFromOnboarding) {
        analytics.trackOnboardingVoiceTaskCreated({
          taskCount: displayTasks.length + displayRecurringTasks.length + displayNotes.length,
        });
      }
      router.back();
      // Delay the toast slightly to ensure it appears after the sheet has fully closed
      requestIdleCallback(() => Toast.show({ type: "success", text1: t("success.taskAdded") }));
    }
    // Failed mutations are already handled by the global mutationCache.onError (toast + Sentry).
  };

  const handleMicPressIn = () => {
    if (isFromOnboarding) {
      micPressCount.current += 1;
      analytics.trackOnboardingVoiceMicPressed({ attempt: micPressCount.current });
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    heldLongEnough.current = false;
    hideHoldHintLater.cancel();
    setIsHoldHintVisible(false);
    void startListening();
  };

  // Released before MIN_HOLD_MS: discard, but never silently.
  const handleMicMisfire = async () => {
    micShakeX.value = withSequence(
      ...[-8, 8, -5, 5, 0].map((x) => withTiming(x, { duration: 50 })),
    );
    setIsHoldHintVisible(true);
    hideHoldHintLater();
    await cancelListening(); // iOS mutes haptics while the mic is open

    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  };

  const handleMicSubmit = async () => {
    const didSubmit = await stopAndUpload();
    if (didSubmit) {
      hasSubmittedAiRequest.current = true;
    }
  };

  const handleMicRelease = () => {
    if (heldLongEnough.current) {
      void handleMicSubmit();
    } else {
      void handleMicMisfire();
    }
  };

  const markHeldLongEnough = () => {
    heldLongEnough.current = true;
  };

  const handleSwitchToText = () => {
    hasChosenTextMode.current = true;
    setIsHoldHintVisible(false);
    setInputMode("text"); // TextInput autoFocus pops the keyboard on mount
  };

  // The mic button is where permission gets asked for. The tap only raises the system prompt;
  // recording still needs a separate hold, and the sheet stays put whichever way the user answers.
  const handleSwitchToVoice = async () => {
    const resolved = await requestMic();

    if (resolved !== "granted") {
      // A rejection at the system prompt has already answered the tap. A blocked mic shows no
      // prompt at all, so without this the button would look broken.
      if (resolved === "blocked") {
        setIsMicDisabledReasonVisible(true);
        hideMicDisabledReasonLater();
      }
      return;
    }

    hasChosenTextMode.current = false;
    Keyboard.dismiss();
    setInputMode("voice");
  };

  return (
    <View className="flex-1 bg-transparent">
      <Pressable className="absolute inset-0" onPress={handleDismiss} pointerEvents="auto" />
      <View style={{ flex: 1, justifyContent: "flex-end" }} pointerEvents="box-none">
        <LinearGradient
          colors={["#A3DC2F", "#2F80ED"]}
          start={{ x: 0.3, y: 0 }}
          end={{ x: 0.7, y: 1 }}
          style={{ height: height * 0.8, borderRadius: 20 }}
        >
          <View className="flex-1 items-center">
            {/* Top row - dismiss button */}
            <View className="w-full items-end px-6 pt-4 pb-2">
              <Pressable onPress={handleDismiss} accessibilityLabel="Stop">
                <MaterialCommunityIcons name="chevron-down" size={32} color="white" />
              </Pressable>
            </View>

            {/* Hint text (no results) */}
            {!hasContent && (
              <View className={`flex-1 w-full ${isKeyboardVisible ? "opacity-0" : "opacity-100"}`}>
                <VoiceHintText
                  label={isFromOnboarding ? tOnboarding("voice-coach.sheetLabel") : undefined}
                  hint={
                    isFromOnboarding
                      ? tOnboarding(
                          // Keep the voice hint while the mic check runs: the sheet starts in
                          // text mode and flips to voice once the grant is known.
                          inputMode === "text" && micStatus !== "checking"
                            ? "voice-coach.sheetHintTyping"
                            : "voice-coach.sheetHint",
                        )
                      : undefined
                  }
                />
              </View>
            )}

            {hasContent && (
              <Animated.View className="w-full flex-1" style={listKeyboardPad}>
                <AiResultList
                  aiTasks={displayTasks}
                  aiRecurringTasks={displayRecurringTasks}
                  aiNotes={displayNotes}
                  onDeleteTask={deleteDraftTask}
                  onDeleteRecurring={deleteDraftRecurringTask}
                  onDeleteNote={deleteDraftNote}
                  isGenerating={isAiGenerating}
                />
              </Animated.View>
            )}

            {isAiGenerating && !!transcript && (
              <Text className="mx-6 mb-2 text-center italic text-white/70" numberOfLines={3}>
                &ldquo;{transcript}&rdquo;
              </Text>
            )}

            {!hasContent && (
              <ListeningIndicator
                isRecording={isRecording}
                isAiGenerating={isAiGenerating}
                isConnecting={isConnectingHintVisible}
                isHoldHintVisible={isHoldHintVisible}
              />
            )}

            {(isAiGenerating || isConnectingHintVisible) && hasContent && (
              <Text className="mb-2 text-[13px] text-white/60">
                {isConnectingHintVisible
                  ? t("voiceListening.connecting")
                  : `${t("voiceListening.aiThinking")}…`}
              </Text>
            )}

            <KeyboardStickyView className="w-full">
              {isMicRefused && (
                <MicPermissionHint
                  showDisabledReason={isMicDisabledReasonVisible}
                  showSettingsButton={needsSettings}
                  onOpenSettings={openSettings}
                />
              )}

              <VoiceTooQuietHint
                visible={isTooQuiet}
                message={t("errors.tooQuietHint")}
                variant="onDark"
              />

              <View
                className="w-full flex-row items-center px-6 gap-4"
                style={{ paddingBottom: bottomPadding }}
              >
                <View className="flex-1 flex-row items-center gap-4">
                  {/* Mode toggle: keyboard icon (voice mode) / mic icon (text mode) */}
                  <Pressable
                    onPress={
                      inputMode === "voice" ? handleSwitchToText : () => void handleSwitchToVoice()
                    }
                    className="w-14 h-14 rounded-full items-center justify-center"
                    style={{
                      backgroundColor: "rgba(255,255,255,0.25)",
                      opacity: isAiGenerating || isRecording ? 0.4 : 1,
                    }}
                    disabled={isAiGenerating || isRecording || micStatus === "checking"}
                  >
                    <MaterialCommunityIcons
                      name={inputMode === "voice" ? "keyboard-outline" : "microphone"}
                      size={28}
                      color="white"
                    />
                  </Pressable>

                  {/* Voice mode: hold-to-talk pill (waveform while recording). Text mode: input. */}
                  <Animated.View
                    className="flex-1 items-center justify-center"
                    style={micShakeStyle}
                  >
                    {micStatus === "checking" ? (
                      // Hold the row empty until the grant is known: the text input autofocuses,
                      // and flashing the keyboard at a user whose mic works would be wrong.
                      <View className="h-14 w-full" />
                    ) : inputMode === "voice" ? (
                      <HoldToTalkPill
                        isRecording={isRecording}
                        disabled={isAiGenerating}
                        minHoldMs={MIN_HOLD_MS}
                        onPressIn={handleMicPressIn}
                        onPressOut={handleMicRelease}
                        onHeldLongEnough={markHeldLongEnough}
                      />
                    ) : (
                      <TextInput
                        autoFocus
                        value={textInput}
                        onChangeText={setTextInput}
                        onSubmitEditing={() => void handleSubmitText()}
                        placeholder={t("input.placeholder")}
                        placeholderTextColor="rgba(255,255,255,0.6)"
                        returnKeyType="send"
                        // Wraps long sentences so they can be read back; return still sends.
                        multiline
                        submitBehavior="blurAndSubmit"
                        textAlignVertical="top"
                        editable={!isAiGenerating}
                        className={`w-full text-white font-baloo text-base px-4 py-4 bg-white/25 rounded-[28px] min-h-14 max-h-32 ${isAiGenerating ? "opacity-40" : "opacity-100"}`}
                      />
                    )}
                  </Animated.View>
                </View>
                {hasContent && !isKeyboardVisible && (
                  <Pressable
                    onPress={() => void handleAddAll()}
                    accessibilityLabel="Confirm"
                    className="w-14 h-14 rounded-full items-center justify-center"
                    style={{
                      backgroundColor: "rgba(255,255,255,0.25)",
                      opacity: isAiGenerating ? 0.4 : 1,
                    }}
                    disabled={isAiGenerating}
                  >
                    <MaterialCommunityIcons name="check" size={28} color="white" />
                  </Pressable>
                )}
              </View>
            </KeyboardStickyView>
          </View>
        </LinearGradient>
      </View>
      <Toast config={toastConfig} position="bottom" bottomOffset={120} />
    </View>
  );
}
