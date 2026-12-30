import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

import { codeTheme } from "./code-theme.ts";

export default defineConfig({
  compressHTML: true,
  devToolbar: { enabled: false },
  integrations: [
    starlight({
      components: {
        Head: "./src/components/docs/Head.astro",
        MarkdownContent: "./src/components/docs/Text.astro",
        PageTitle: "./src/components/docs/PageTitle.astro",
        SiteTitle: "./src/components/docs/SiteTitle.astro",
        ThemeProvider: "./src/components/docs/Nothing.astro",
        SocialIcons: "./src/components/docs/Github.astro",
        ThemeSelect: "./src/components/docs/Nothing.astro",
      },
      customCss: ["./src/styles/docs.css"],
      editLink: {
        baseUrl: "https://github.com/ueberBrot/purgatory/edit/main/apps/site/",
      },
      expressiveCode: {
        defaultProps: { frame: "none" },
        emitExternalStylesheet: false,
        styleOverrides: {
          borderRadius: "0.375rem",
          borderWidth: "0",
          codeFontFamily: "var(--face-text)",
          codeFontSize: "var(--size-code)",
          codeLineHeight: "1.75",
          codePaddingBlock: "1.15rem",
          codePaddingInline: "1.35rem",
          uiFontFamily: "var(--face-text)",
        },
        themes: [codeTheme],
      },
      sidebar: [
        {
          items: ["docs/install"],
          label: "Start",
        },
        {
          items: [
            "docs/review",
            "docs/coding-agents",
            { label: "Hosts, ports, and logins", slug: "docs/network" },
            "docs/virtual-machines",
            "docs/logs",
            "docs/programs",
          ],
          label: "Guides",
        },
        {
          items: ["docs/limits"],
          label: "Reference",
        },
      ],
      title: "Purgatory",
    }),
  ],
});
