import { spawnSync } from "node:child_process";

import type { LLMock } from "@copilotkit/aimock";

export const PROMPT = "Do what the model says.";

interface ToolCall {
  arguments: Record<string, string>;
  name: string;
  namespace?: string;
}

export const isInstalled = (agent: string) =>
  spawnSync(agent, ["--version"]).status === 0;

export const claudeEnv = (url: string) => ({
  ANTHROPIC_API_KEY: "mock",
  ANTHROPIC_BASE_URL: url,
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
});

export const codexEnv = { MOCK_KEY: "mock" };

export const codexModel = (url: string) => [
  "--config=model_provider='mock'",
  `--config=model_providers.mock={name='mock',base_url='${url}/v1',env_key='MOCK_KEY',wire_api='responses'}`,
];

export const askFor = (model: LLMock, call: ToolCall) => {
  model.on(
    { hasToolResult: false, userMessage: PROMPT },
    { toolCalls: [call] }
  );
  model.on({ hasToolResult: true }, { content: "done" });
};

export const piModel = (url: string) => [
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
];
