import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: {
      command: "src/command.ts",
      index: "src/index.ts",
      mcp: "src/mcp.ts",
      "pi-durable": "src/pi-durable.ts",
      "tanstack-ai": "src/tanstack-ai.ts",
    },
    fixedExtension: false,
  },
});
