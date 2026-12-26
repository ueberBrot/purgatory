import { ExpressiveCodeTheme } from "@astrojs/starlight/expressive-code";

export const codeTheme = new ExpressiveCodeTheme({
  colors: {
    "editor.background": "#0e0e13",
    "editor.foreground": "#efe9db",
  },
  name: "purgatory",
  tokenColors: [
    {
      scope: ["comment", "punctuation.definition.comment"],
      settings: { foreground: "#97949c" },
    },
    {
      scope: ["string", "constant.other.symbol"],
      settings: { foreground: "#b4cc92" },
    },
    {
      scope: ["string.unquoted"],
      settings: { foreground: "#efe9db" },
    },
    {
      scope: ["keyword", "storage", "constant.language", "constant.numeric"],
      settings: { foreground: "#ff6371" },
    },
  ],
  type: "dark",
});
