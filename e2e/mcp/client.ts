import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

import { PURGATORY } from "../build-purgatory.ts";
import type { World } from "../world.ts";

type Server = World & { program?: string };

export const transport = (
  { env, program = PURGATORY, project }: Server,
  ...options: string[]
) =>
  new StdioClientTransport({
    args: ["mcp", ...options],
    command: program,
    cwd: project,
    env,
  });

export const connect = async (
  world: Server,
  mode: "auto" | "legacy",
  ...options: string[]
) => {
  const client = new Client(
    { name: "e2e", version: "1.0.0" },
    { versionNegotiation: { mode } }
  );

  await client.connect(transport(world, ...options));

  return Object.assign(client, {
    [Symbol.asyncDispose]: async () => {
      await client.close();
    },
  });
};

export const callFor = async (
  client: Client,
  name: string,
  input: Record<string, boolean | number | string | string[]> = {}
) => JSON.stringify(await client.callTool({ arguments: input, name }));

export const sandboxId = (answer: string) =>
  /Sandbox (?<id>\w+) is ready/u.exec(answer)?.groups?.id ?? "";
