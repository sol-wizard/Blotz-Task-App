import Ionicons from "@react-native-vector-icons/ionicons/static";
import { Text } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";

type Props = {
  visible: boolean;
  message: string;
  variant?: "onLight" | "onDark";
};

/** Floating pill shown above the mic bar when voice input stays too quiet. */
export function VoiceTooQuietHint({ visible, message, variant = "onLight" }: Props) {
  if (!visible) return null;

  const isDark = variant === "onDark";

  return (
    <Animated.View
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(150)}
      accessibilityLiveRegion="polite"
      className={`self-center flex-row items-center gap-1.5 rounded-full px-3.5 py-1.5 mb-2 border ${
        isDark ? "bg-black/60 border-white/25" : "bg-[#FFF7ED] border-[#FDBA74]"
      }`}
    >
      <Ionicons name="mic-outline" size={14} color={isDark ? "#FDE68A" : "#C2410C"} />
      <Text className={`font-baloo text-xs ${isDark ? "text-white" : "text-[#9A3412]"}`}>
        {message}
      </Text>
    </Animated.View>
  );
}
