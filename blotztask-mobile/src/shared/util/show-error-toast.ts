import Toast from "react-native-toast-message";

// Extra data the error toast layout reads (toast-config.tsx).
export type ErrorToastProps = {
  sentryEventId?: string;
  // False where 「反馈」 can't help, e.g. the user is about to be signed out.
  // (On the feedback screen itself the toast hides it on its own.)
  showFeedback?: boolean;
};

export function showErrorToast(message: string, props: ErrorToastProps = {}) {
  Toast.show({
    type: "error",
    text1: message,
    // 8 s with 「反馈」 (the library's 4 s default is too short to read the error and tap it).
    visibilityTime: props.showFeedback === false ? 4000 : 8000,
    props,
  });
}
