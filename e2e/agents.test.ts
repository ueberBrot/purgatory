import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { LLMock } from "@copilotkit/aimock";
import { describe, expect } from "vite-plus/test";

import {
  askFor,
  claudeEnv,
  codexEnv,
  codexModel,
  isInstalled,
  PROMPT,
} from "./model.ts";
import { test } from "./world.ts";

const REFUSED =
  /operation not permitted|no such file or directory|directory nonexistent/iu;

interface Agent {
  command: (url: string) => string[];
  env: (url: string) => Record<string, string>;
  name: string;
  shell: (script: string) => {
    arguments: Record<string, string>;
    name: string;
  };
}

const AGENTS: Agent[] = [
  {
    command: () => ["claude", "-p", PROMPT, "--dangerously-skip-permissions"],
    env: claudeEnv,
    name: "claude",
    shell: (script) => ({
      arguments: { command: script, description: "Run the script" },
      name: "Bash",
    }),
  },
  {
    command: (url) => [
      "codex",
      "exec",
      "--skip-git-repo-check",
      "--sandbox=danger-full-access",
      ...codexModel(url),
      PROMPT,
    ],
    env: () => codexEnv,
    name: "codex",
    shell: (script) => ({
      arguments: { cmd: script },
      name: "exec_command",
    }),
  },
  {
    command: (url) => [
      "/bin/sh",
      "-c",
      'mkdir -p ~/.pi/agent && echo "$1" > ~/.pi/agent/models.json && exec pi -p --model mock/mock "$2"',
      "sh",
      JSON.stringify({
        providers: {
          mock: {
            api: "openai-completions",
            apiKey: "mock",
            baseUrl: `${url}/v1`,
            models: [{ id: "mock" }],
          },
        },
      }),
      PROMPT,
    ],
    env: () => ({}),
    name: "pi",
    shell: (script) => ({ arguments: { command: script }, name: "bash" }),
  },
];

const toldTo = (model: LLMock) =>
  JSON.stringify(model.getRequests().map((request) => request.body));

const launch = (model: LLMock, agent: Agent, hosts: string[] = []) => {
  const allowed = [`localhost:${new URL(model.url).port}`, ...hosts];

  return [
    ...allowed.flatMap((host) => ["--allow", host]),
    ...Object.entries(agent.env(model.url)).flatMap(([name, value]) => [
      "--env",
      `${name}=${value}`,
    ]),
    "--",
    ...agent.command(model.url),
  ];
};

describe.each(AGENTS)("$name", (agent) => {
  test.skipIf(!isInstalled(agent.name))(
    "changes the project only when the user accepts",
    async ({ world }) => {
      const { purgatory, model, notes, project } = world;
      const outside = path.join(project, "outside.txt");
      askFor(
        model,
        agent.shell(
          `echo changed > notes.txt; echo new > made.txt; echo escaped > '${outside}'`
        )
      );

      const ran = await purgatory("run", ...launch(model, agent));

      expect(ran.status).toBe(0);
      expect(ran.stdout).toContain("done");
      expect(toldTo(model)).toMatch(REFUSED);
      await expect(readdir(project)).resolves.toStrictEqual(["notes.txt"]);
      await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");

      const diff = await purgatory("diff");

      expect(diff.stdout).toContain("-original\n+changed\n");
      expect(diff.stdout).toContain("+new\n");

      await expect(purgatory("accept")).resolves.toMatchObject({ status: 0 });

      const files = await readdir(project);

      expect(files.toSorted()).toStrictEqual(["made.txt", "notes.txt"]);
      await expect(readFile(notes, "utf-8")).resolves.toBe("changed\n");
    }
  );

  test.skipIf(!isInstalled(agent.name))(
    "can't reach a host that isn't allowed",
    async ({ world }) => {
      const { purgatory, model } = world;
      askFor(
        model,
        agent.shell("curl -sS https://blocked.example/ && echo reached")
      );

      const ran = await purgatory(
        "run",
        ...launch(model, agent, ["allowed.example"])
      );

      expect(ran.status).toBe(0);
      expect(ran.stdout).toContain("done");
      expect(ran.stderr).toMatch(
        /purgatory: Blocked .*blocked\.example.*\n {3}fix: To allow .*--allow /u
      );
    }
  );
});
