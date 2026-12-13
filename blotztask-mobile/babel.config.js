module.exports = function (api) {
  api.cache(true);
  return {
    presets: [["babel-preset-expo", { jsxImportSource: "nativewind" }]],
    plugins: [
      require("react-native-css-interop/dist/babel-plugin").default,
      [
        "@babel/plugin-transform-react-jsx",
        { runtime: "automatic", importSource: "react-native-css-interop" },
      ],
      "react-native-reanimated/plugin",
    ],
    overrides: [
      {
        // LogBox's Pressable uses a style callback for the dark background behind its white text.
        // CSS interop flattens that callback, so render this internal button with plain React JSX.
        test: (filename) => /[/\\]react-native[/\\]Libraries[/\\]LogBox[/\\]UI[/\\]LogBoxButton\.js$/.test(filename ?? ""),
        plugins: [
          ["@babel/plugin-transform-react-jsx", { runtime: "automatic", importSource: "react" }],
        ],
      },
    ],
  };
};
