import fmt from "ultracite/oxfmt";
import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";
import { selectJsPlugins } from "ultracite/oxlint/js-plugins";
import landmines from "ultracite/oxlint/landmines";
import vitest from "ultracite/oxlint/vitest";
import { defineConfig } from "vite-plus";

const plugins = selectJsPlugins(["sonarjs"]);
const site = "apps/site";
const toolFolders = [".agents/**", ".claude/**"];

export default defineConfig({
  fmt: {
    ...fmt,
    ignorePatterns: [...fmt.ignorePatterns, ...toolFolders, "**/*.md"],
  },
  lint: {
    env: { browser: false, node: true },
    extends: [core, antiSlop, landmines, plugins, vitest],
    ignorePatterns: [...(core.ignorePatterns ?? []), ...toolFolders],
    options: { typeAware: true, typeCheck: true },
    overrides: [
      {
        files: ["e2e/**"],
        plugins: ["vitest"],
        rules: {
          "landmines/no-cold-start-in-test": "off",
          "vitest/max-expects": "off",
          "vitest/no-standalone-expect": [
            "error",
            {
              additionalTestBlockFunctions: ["test", "test.for", "test.skipIf"],
            },
          ],
        },
      },
      {
        files: ["apps/site/**/*.astro"],
        rules: {
          "sonarjs/unused-import": "off",
          "unicorn/filename-case": "off",
        },
      },
      {
        files: ["vite.config.ts"],
        rules: { "landmines/no-flake-masking": "off" },
      },
    ],
    rules: {
      "landmines/no-comments": [
        "error",
        {
          allow: ["WARNING", "SAFETY"],
          publicApi: [
            "/packages/purgatory/src/",
            "/packages/purgatory-effect/src/",
          ],
        },
      ],
      "sonarjs/no-os-command-from-path": "off",
    },
  },
  resolve: { tsconfigPaths: true },
  run: {
    cache: false,
    tasks: {
      bench: "vpx bench/run.ts",
      build: "scripts/build.sh ./purgatory --release",
      check: [
        "blood check --all-errors",
        "blood lint",
        "vp run site:check",
        "vp check",
        "vp run semguard",
        "vp run spock",
      ],
      deps: "taze",
      pack: "vpx scripts/pack.ts",
      semguard: "semguard check --no-server",
      setup: ["blood pkg fetch", "vp run site:setup"],
      "site:build": { command: "vp exec astro build", cwd: site },
      "site:check": { command: "vp exec astro check", cwd: site },
      "site:dev": { command: "vp exec astro dev", cwd: site },
      "site:preview": { command: "vp exec astro preview", cwd: site },
      "site:setup": { command: "vp install --frozen-lockfile", cwd: site },
      spock: [
        "spock fmt --check spec",
        "spock lint spec",
        "spock check --no-config --exact --no-cache --quiet spec",
      ],
      test: ["vp run test:blood", "vp run test:e2e"],
      "test:blood": "BLOOD_TEST_TIMEOUT_MS=240000 blood test",
      "test:e2e": "vp test run",
      version: ["changeset version", "vpx scripts/version.ts"],
    },
  },
  test: {
    globalSetup: "./e2e/build-purgatory.ts",
    include: ["e2e/**/*.test.ts"],
    testTimeout: 60_000,
  },
});
