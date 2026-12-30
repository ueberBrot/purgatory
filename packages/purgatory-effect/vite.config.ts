import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    dts: true,
    entry: {
      ai: "src/ai.ts",
      index: "src/index.ts",
    },
    fixedExtension: false,
    platform: "node",
  },
});
