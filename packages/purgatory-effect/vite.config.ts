import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      ai: "src/ai.ts",
      index: "src/index.ts",
    },
    fixedExtension: false,
  },
});
