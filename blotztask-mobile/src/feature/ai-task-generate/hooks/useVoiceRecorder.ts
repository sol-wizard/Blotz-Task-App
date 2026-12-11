import { useTranslation } from "react-i18next";
import { showErrorToast } from "@/shared/util/show-error-toast";
import {
  useVoiceRecorder as useSharedVoiceRecorder,
  VoiceRecordingFailure,
} from "@/shared/hooks/useVoiceRecorder";

export type { VoiceRecordingFailure };

// onFailure lets each caller report failures its own way (the AI sheet sends them to PostHog).
export function useVoiceRecorder(
  submitAudioForTranscription: (uri: string, releasedAt: number) => Promise<void>,
  onFailure?: (failure: VoiceRecordingFailure) => void,
) {
  const { t } = useTranslation("aiTaskGenerate");
  return useSharedVoiceRecorder(submitAudioForTranscription, {
    // No speech is not a bug, so it gets no 「反馈」 button; a failed recording might be one.
    onError: (error) =>
      showErrorToast(t(`errors.${error}`), { showFeedback: error !== "emptyAudio" }),
    onFailure,
  });
}
