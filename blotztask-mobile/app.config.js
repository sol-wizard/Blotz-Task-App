import widgetConfig from "./app-widget.config.cjs";

const { androidWidgetConfig, iosWidgetConfig } = widgetConfig;

export default {
  expo: {
    locales: {
      "zh-Hans": "./src/i18n/locales/zh/native.json",
    },
    // APP_DISPLAY_NAME lets a test-lane build (e.g. "Blotz V2") show a distinct icon
    // label while keeping the same bundle ID; see the v2-preview profile in eas.json.
    name: process.env.APP_DISPLAY_NAME ?? "BlotzTask",
    icon: "./assets/images-png/blotz-icon.png",
    slug: "BlotzTask",
    owner: "blotz",
    version: process.env.APP_VERSION ?? "1.0.0",
    runtimeVersion: process.env.APP_VERSION ?? "1.0.0",
    orientation: "portrait",
    scheme: "blotztask",
    userInterfaceStyle: "light",
    ios: {
      supportsTablet: false,
      bundleIdentifier: process.env.BUNDLE_IDENTIFIER ?? "com.Blotz.BlotzTask",
      usesAppleSignIn: true,
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        CFBundleDevelopmentRegion: "en",
        CFBundleLocalizations: ["en", "zh-Hans"],
        NSPhotoLibraryUsageDescription:
          "Allow access to your photo library so you can attach images to tasks and notes (e.g., a screenshot or receipt).",
        NSPhotoLibraryAddUsageDescription:
          "Allow saving images to your photo library when you export or download images from BlotzTask (e.g., a shared task card).",
        NSCameraUsageDescription:
          "Allow camera access so you can take a photo and attach it to a task or note (e.g., a document, whiteboard, or receipt).",
        NSSpeechRecognitionUsageDescription:
          "BlotzTask uses speech recognition to turn your voice into text for creating tasks and notes.",
        NSMicrophoneUsageDescription:
          "BlotzTask uses the microphone for voice input so you can dictate tasks and notes. Audio is used only for speech-to-text and is not stored.",
        NSMotionUsageDescription:
          "BlotzTask uses motion data for an optional shake interaction in the app (e.g., to animate capsule-toy style effects). Motion data is not stored.",
        NSLocationWhenInUseUsageDescription:
          "BlotzTask uses your location to provide location-aware features when you choose to use them. Your location is not stored.",
      },
      appleTeamId: process.env.EXPO_APPLE_TEAM_ID ?? "Z6GFDAYSP9",
      icon: "./assets/images-png/blotz-icon.png",
    },
    android: {
      package: "com.blotz.blotztask",
      permissions: ["android.permission.RECORD_AUDIO", "android.permission.ACCESS_FINE_LOCATION"],
      // expo-image-picker's manifest adds CAMERA, but the app only picks from the library.
      // expo-screen-capture's adds READ_MEDIA_IMAGES for Android 13 screenshot detection; the app only listens on Android 14+.
      blockedPermissions: [
        "android.permission.READ_CALENDAR",
        "android.permission.WRITE_CALENDAR",
        "android.permission.CAMERA",
        "android.permission.READ_MEDIA_IMAGES",
      ],
    },
    web: {
      bundler: "metro",
      output: "static",
    },
    plugins: [
      "expo-router",
      "expo-iap",
      [
        "expo-dev-client",
        {
          launchMode: "most-recent",
        },
      ],
      [
        "react-native-auth0",
        {
          domain: "auth.blotztask.com",
        },
      ],
      "expo-font",
      "expo-localization",
      [
        "@sentry/react-native/expo",
        {
          url: "https://sentry.io/",
          project: "blotz-app",
          organization: "blotz",
        },
      ],
      ["expo-audio", { enableBackgroundPlayback: false }],
      "expo-asset",
      ["expo-build-properties", { ios: { enableSceneSupport: true } }],
      "@react-native-vector-icons/ionicons",
      "@react-native-vector-icons/feather",
      "@react-native-vector-icons/material-design-icons",
      "@react-native-vector-icons/material-icons",
      "expo-image",
      "expo-sharing",
      "expo-web-browser",
      [
        "expo-splash-screen",
        {
          backgroundColor: "#ffffff",
          image: "./assets/images-png/blotz-icon.png",
          imageWidth: 200,
        },
      ],
      "expo-status-bar",
      ["expo-widgets", iosWidgetConfig],
      ["react-native-android-widget", androidWidgetConfig],
      "./plugins/withAndroidWorkManagerFix",
    ],
    experiments: {
      typedRoutes: true,
    },
    extra: {
      router: {},
      eas: {
        projectId: "8e8ffbf2-206b-4d9b-b11c-a387b49a3126",
      },
    },
    updates: {
      enabled: false,
    },
  },
};
