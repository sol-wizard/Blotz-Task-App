import { View, Text } from "react-native";
import { useTranslation } from "react-i18next";

type Props = {
  isRecording: boolean;
  isAiGenerating: boolean;
  isConnecting: boolean;
  isHoldHintVisible: boolean;
};

export function ListeningIndicator({
  isRecording,
  isAiGenerating,
  isConnecting,
  isHoldHintVisible,
}: Props) {
  const { t } = useTranslation("aiTaskGenerate");
  const isActive = isRecording || isAiGenerating;

  // Recording works without a connection, so "Listening" wins over "Connecting".
  const getTitle = () => {
    if (isRecording) return t("voiceListening.title");
    if (isConnecting) return t("voiceListening.connecting");
    return isAiGenerating ? t("voiceListening.aiThinking") : t("voiceListening.title");
  };

  return (
    <View className="items-center px-8 pb-4">
      <Text
        className="text-white font-balooBold text-xl mb-1"
        style={{ opacity: isActive || isConnecting ? 1 : 0 }}
      >
        {getTitle()}
      </Text>
      <Text
        className="text-white/70 font-baloo text-sm text-center"
        style={{ opacity: isActive || isHoldHintVisible ? 1 : 0 }}
      >
        {isHoldHintVisible ? t("errors.holdLonger") : t("voiceListening.subtitle")}
      </Text>
    </View>
  );
}
