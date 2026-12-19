import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Keyboard,
  TextInput,
  type NativeSyntheticEvent,
  type TextInputSelectionChangeEventData,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useKeyboardState, KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useForm, useWatch } from "react-hook-form";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as Haptics from "expo-haptics";
import Toast from "react-native-toast-message";
import { showErrorToast } from "@/shared/util/show-error-toast";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons/static";
import { useTranslation } from "react-i18next";
import { useDebouncedCallback } from "use-debounce";

import { FormTextInput } from "@/shared/components/form-text-input";
import { HoldToTalkPill } from "@/feature/ai-task-generate/component/hold-to-talk-pill";
import { MicPermissionHint } from "@/feature/ai-task-generate/component/mic-permission-hint";
import { useVoiceRecorder } from "@/feature/ai-task-generate/hooks/useVoiceRecorder";
import { VoiceTooQuietHint } from "@/shared/components/VoiceTooQuietHint";
import { useMicPermission } from "@/feature/ai-task-generate/hooks/useMicPermission";
import { useSubmitFeedbackMutation } from "../hooks/useSubmitFeedbackMutation";
import { useTranscribeFeedbackMutation } from "../hooks/useTranscribeFeedbackMutation";
import { insertTranscript, type TextSelection } from "../util/append-transcript";
import { compressFeedbackImage } from "../util/compress-feedback-image";
import { FeedbackImage } from "../modals/feedback-image";
import { analytics } from "@/shared/services/analytics";
import { SCREEN_NAMES } from "@/shared/constants/posthog-events";
import { theme } from "@/shared/constants/theme";

const MAX_TEXT_LENGTH = 500;
// The backend takes at most 3 pictures per feedback; the screenshot-card picture counts as one.
const MAX_IMAGES = 3;
const THUMBNAIL_SIZE = 64;
// Same as the AI sheet: shorter presses are accidental taps and are thrown away.
const MIN_HOLD_MS = 300;
// Same as the AI sheet: how long the "mic is off" reason replaces the caption.
const HINT_AUTO_HIDE_MS = 2500;

// Set when the screen opens with something already attached: from the screenshot card (the page),
// or from 「反馈」 on an error toast (route `error-feedback`: the page plus the error).
type FeedbackRouteParams = {
  imageUri?: string;
  imageWidth?: string;
  imageHeight?: string;
  errorMessage?: string;
  errorEventId?: string;
};

export default function SettingsFeedbackScreen({
  // Under Settings the tab bar covers the home indicator; as a modal the screen pads it itself.
  hasTabBar = true,
}: {
  hasTabBar?: boolean;
}) {
  const router = useRouter();
  const { imageUri, imageWidth, imageHeight, errorMessage, errorEventId } =
    useLocalSearchParams<FeedbackRouteParams>();
  const { t } = useTranslation("settings");
  // Sent as the first line of the text, so the Lark row says which error this is about.
  const errorLine = errorMessage ? t("feedback.aboutError", { message: errorMessage }) : null;
  // Leaves room for the error line and its line break inside the backend's 500-character limit.
  const maxTextLength = errorLine
    ? Math.max(0, MAX_TEXT_LENGTH - errorLine.length - 1)
    : MAX_TEXT_LENGTH;
  const { t: tVoice } = useTranslation("aiTaskGenerate");
  const { control, handleSubmit, getValues, setValue } = useForm<{ text: string }>({
    defaultValues: { text: "" },
  });
  const text = useWatch({ control, name: "text" });
  const [images, setImages] = useState<FeedbackImage[]>(() =>
    imageUri ? [{ uri: imageUri, width: Number(imageWidth), height: Number(imageHeight) }] : [],
  );
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const { submitFeedback, isSubmitting } = useSubmitFeedbackMutation();
  const textInputRef = useRef<TextInput>(null);
  const lastSelectionRef = useRef<TextSelection | undefined>(undefined);
  const [requestedSelection, setRequestedSelection] = useState<TextSelection | undefined>(
    undefined,
  );
  const { isVisible: isKeyboardVisible } = useKeyboardState();
  const { transcribeFeedback, isTranscribing } = useTranscribeFeedbackMutation();

  const { isRecording, isTooQuiet, startListening, stopAndUpload, cancelListening } =
    useVoiceRecorder(addSpokenText);
  const { isMicUsable, isMicRefused, needsSettings, requestMic, openSettings } = useMicPermission();
  // A blocked mic shows no system prompt, so the hint states the reason for a moment instead.
  const [isMicDisabledReasonVisible, setIsMicDisabledReasonVisible] = useState(false);
  const hideMicDisabledReasonLater = useDebouncedCallback(
    () => setIsMicDisabledReasonVisible(false),
    HINT_AUTO_HIDE_MS,
  );

  // Refs, not state: they are read in the release handler of the same press.
  const hasStartedRecording = useRef(false);
  const heldLongEnough = useRef(false);

  // A ref, not state, so a fast double tap can't send twice before the re-render.
  const isSendingRef = useRef(false);

  const isVoiceBusy = isRecording || isTranscribing;
  // With an error attached, the error line alone is enough to send.
  const canSubmit =
    (text.trim().length > 0 || errorLine !== null) &&
    !isSubmitting &&
    !isProcessingImage &&
    !isVoiceBusy;
  const canEditImage = !isSubmitting && !isProcessingImage;

  useEffect(() => {
    analytics.trackScreenViewed(SCREEN_NAMES.SETTINGS_FEEDBACK);
  }, []);

  const releaseRequestedSelection = () => {
    setRequestedSelection(undefined);
  };

  const handleSelectionChange = (
    event: NativeSyntheticEvent<TextInputSelectionChangeEventData>,
  ) => {
    const next = event.nativeEvent.selection;
    lastSelectionRef.current = next;
    // The cursor is controlled for one update only. Native typing and selection take over.
    releaseRequestedSelection();
  };

  // Read the latest text and cursor after transcription; errors use the global handler.
  async function addSpokenText(uri: string) {
    const transcript = await transcribeFeedback(uri);
    const current = getValues("text");
    const previousSelection = lastSelectionRef.current ?? {
      start: current.length,
      end: current.length,
    };
    const result = insertTranscript(current, transcript, maxTextLength, previousSelection);
    if (
      result.text === current &&
      result.selection.start === previousSelection.start &&
      result.selection.end === previousSelection.end
    ) {
      return;
    }

    // Update the ref immediately so the next recording continues at this position.
    lastSelectionRef.current = result.selection;
    if (result.text !== current) setValue("text", result.text, { shouldDirty: true });
    setRequestedSelection(result.selection);
  }

  const handlePickImages = async () => {
    const room = MAX_IMAGES - images.length;
    if (room <= 0) return;
    setIsProcessingImage(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: room,
        orderedSelection: true,
      });
      if (result.canceled || !result.assets?.length) return;

      // Some Android pickers ignore selectionLimit, so keep only what still fits.
      const picked = result.assets.slice(0, room);
      if (result.assets.length > room) {
        Toast.show({ type: "info", text1: t("feedback.tooManyImages", { count: room }) });
      }

      // One at a time, so three full-size photos are never decoded at once.
      const added: FeedbackImage[] = [];
      let hasFailed = false;
      for (const asset of picked) {
        try {
          added.push(await compressFeedbackImage(asset.uri, asset.width, asset.height));
        } catch {
          hasFailed = true;
        }
      }
      if (added.length > 0) setImages((current) => [...current, ...added].slice(0, MAX_IMAGES));
      if (hasFailed) showErrorToast(t("feedback.imageError"));
    } catch {
      showErrorToast(t("feedback.imageError"));
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleRemoveImage = (uri: string) => {
    setImages((current) => current.filter((image) => image.uri !== uri));
  };

  const handleFormSubmit = async (data: { text: string }) => {
    if (!canSubmit || isSendingRef.current) return;
    isSendingRef.current = true;
    try {
      const typed = data.text.trim();
      const fullText = errorLine ? [errorLine, typed].filter(Boolean).join("\n") : typed;
      await submitFeedback({ text: fullText, images, errorEventId: errorEventId ?? null });
    } catch {
      // The global mutation toast shows the error; the text stays so the user can retry.
      return;
    } finally {
      isSendingRef.current = false;
    }
    router.back();
    // Shown after closing, like the AI sheet does: as a modal this screen has its own toast,
    // which closes with it.
    requestIdleCallback(() => Toast.show({ type: "success", text1: t("feedback.success") }));
  };

  // Built on press, not during render, because handleFormSubmit reads a ref.
  const handlePressSubmit = () => handleSubmit(handleFormSubmit)();

  const handleMicPressIn = async () => {
    heldLongEnough.current = false;
    if (!isMicUsable) {
      // The system prompt takes over this press; the next hold records.
      const status = await requestMic();
      if (status === "blocked") {
        setIsMicDisabledReasonVisible(true);
        hideMicDisabledReasonLater();
      }
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    hasStartedRecording.current = true;
    startListening();
  };

  const handleMicRelease = () => {
    if (!hasStartedRecording.current) return;
    hasStartedRecording.current = false;

    if (heldLongEnough.current) {
      void stopAndUpload();
      return;
    }
    void cancelListening();
    Toast.show({ type: "info", text1: tVoice("errors.holdLonger") });
  };

  const markHeldLongEnough = () => {
    heldLongEnough.current = true;
  };

  // Voice comes first; "Aa" opens the keyboard, and the same button closes it again.
  const handleToggleKeyboard = () => {
    if (isKeyboardVisible) {
      Keyboard.dismiss();
    } else {
      textInputRef.current?.focus();
    }
  };

  return (
    <KeyboardAvoidingView className="flex-1 bg-background" behavior="padding">
      <SafeAreaView className="flex-1" edges={hasTabBar ? ["top"] : ["top", "bottom"]}>
        <View className="flex-row items-center px-5 py-4">
          <Pressable onPress={() => router.back()} className="mr-4">
            <MaterialCommunityIcons name="arrow-left" size={24} color="#444964" />
          </Pressable>
          <Text className="flex-1 text-2xl font-balooBold text-secondary">
            {t("feedback.title")}
          </Text>
          <Pressable
            onPress={handlePressSubmit}
            disabled={!canSubmit}
            className={`px-4 py-1.5 rounded-full ${canSubmit ? "bg-lime-300" : "bg-gray-300"}`}
          >
            <Text className="font-balooBold text-base text-black">
              {isSubmitting ? t("feedback.submitting") : t("feedback.submit")}
            </Text>
          </Pressable>
        </View>

        <ScrollView className="flex-1 px-5" keyboardShouldPersistTaps="handled">
          {errorLine && (
            <Text className="text-sm font-baloo text-secondary/50 mt-4 px-1">{errorLine}</Text>
          )}

          <View className="bg-white rounded-2xl px-4 py-3 mt-4">
            <FormTextInput
              name="text"
              placeholder={t("feedback.placeholder")}
              control={control}
              inputRef={textInputRef}
              className="font-baloo text-lg text-secondary min-h-40"
              inputProps={{
                maxLength: maxTextLength,
                textAlignVertical: "top",
                selection: requestedSelection,
                onSelectionChange: handleSelectionChange,
                onChange: releaseRequestedSelection,
                onTouchStart: releaseRequestedSelection,
              }}
            />
            <Text className="text-sm font-baloo text-secondary/50 text-right">
              {text.length} / {maxTextLength}
            </Text>
          </View>

          <View className="bg-white rounded-2xl px-4 py-3 mt-4">
            {images.length > 0 ? (
              <View className="flex-row items-center gap-3">
                {images.map((image) => (
                  <View key={image.uri}>
                    <Image
                      source={{ uri: image.uri }}
                      style={{ width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE, borderRadius: 8 }}
                    />
                    <Pressable
                      onPress={() => handleRemoveImage(image.uri)}
                      disabled={!canEditImage}
                      accessibilityRole="button"
                      accessibilityLabel={t("feedback.removeImage")}
                      hitSlop={10}
                      className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-secondary items-center justify-center"
                    >
                      <MaterialCommunityIcons
                        name="close"
                        size={14}
                        color={theme.colors.background}
                      />
                    </Pressable>
                  </View>
                ))}
                {images.length < MAX_IMAGES && (
                  <Pressable
                    onPress={handlePickImages}
                    disabled={!canEditImage}
                    accessibilityRole="button"
                    accessibilityLabel={t("feedback.addMoreImages")}
                    style={{ width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE }}
                    className="rounded-lg border border-dashed border-secondary/40 items-center justify-center"
                  >
                    {isProcessingImage ? (
                      <ActivityIndicator color={theme.colors.onSurface} />
                    ) : (
                      <MaterialCommunityIcons
                        name="plus"
                        size={24}
                        color={theme.colors.onSurface}
                      />
                    )}
                  </Pressable>
                )}
              </View>
            ) : (
              <Pressable
                onPress={handlePickImages}
                disabled={!canEditImage}
                className="flex-row items-center"
              >
                <MaterialCommunityIcons name="image-plus" size={22} color="#444964" />
                <Text className="text-base font-baloo text-secondary ml-3">
                  {isProcessingImage ? t("feedback.processingImage") : t("feedback.addImage")}
                </Text>
              </Pressable>
            )}
          </View>

          {text.length === 0 && (
            <View className="mt-6 px-1">
              <Text className="text-sm font-balooBold text-secondary/60">
                {t("feedback.trySaying")}
              </Text>
              <Text className="text-sm font-baloo text-secondary/60 mt-1">
                {t("feedback.trySayingBug")}
              </Text>
              <Text className="text-sm font-baloo text-secondary/60">
                {t("feedback.trySayingIdea")}
              </Text>
            </View>
          )}

          <Text className="text-xs font-baloo text-secondary/50 text-center mt-6">
            {t("feedback.accountNote")}
          </Text>
        </ScrollView>

        {isTranscribing && (
          <Text className="text-sm font-baloo text-secondary/60 text-center">
            {t("feedback.transcribing")}
          </Text>
        )}

        {isMicRefused && (
          <MicPermissionHint
            variant="onLight"
            showDisabledReason={isMicDisabledReasonVisible}
            showSettingsButton={needsSettings}
            onOpenSettings={openSettings}
          />
        )}

        <VoiceTooQuietHint
          visible={isTooQuiet}
          message={t("errors.tooQuietHint", { ns: "aiTaskGenerate" })}
        />

        {/* Under Settings the tab bar covers the home indicator; the modal pads it via SafeAreaView. */}
        <View className="flex-row items-center gap-3 px-5 py-3">
          <Pressable
            onPress={handleToggleKeyboard}
            accessibilityLabel={
              isKeyboardVisible ? t("feedback.hideKeyboard") : t("feedback.useKeyboard")
            }
            className="w-14 h-14 rounded-full bg-white items-center justify-center"
          >
            {isKeyboardVisible ? (
              <MaterialCommunityIcons name="keyboard-close" size={24} color="#444964" />
            ) : (
              <Text className="font-balooBold text-lg text-secondary">Aa</Text>
            )}
          </Pressable>
          <View className="flex-1">
            <HoldToTalkPill
              variant="onLight"
              isRecording={isRecording}
              disabled={isTranscribing || isSubmitting}
              minHoldMs={MIN_HOLD_MS}
              onPressIn={() => void handleMicPressIn()}
              onPressOut={handleMicRelease}
              onHeldLongEnough={markHeldLongEnough}
            />
          </View>
        </View>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}
