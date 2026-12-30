import { Client } from "@modelcontextprotocol/client";
import type { CallToolRequestOptions } from "@modelcontextprotocol/client";
import { EventsClientExtension } from "@modelcontextprotocol/client/ext/events";
import type {
  EventSubscription,
  SubscribeOptions,
} from "@modelcontextprotocol/client/ext/events";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { StdioServerParameters } from "@modelcontextprotocol/client/stdio";

import { folderOf, programOf, PurgatoryError } from "./call.ts";
import type { PurgatoryProject } from "./call.ts";
import { accessFor } from "./commands.ts";
import type { SandboxOptions } from "./commands.ts";
import { isEvent } from "./events.ts";
import type { PurgatoryEvent } from "./events.ts";
import { newSandboxArguments } from "./folders.ts";
import type { MachineAgent } from "./machines.ts";

/** Starts one project server. A reader sees all copies of this project and cannot run commands. */
export type McpOptions =
  | (PurgatoryProject & { readOnly: true })
  | WritableOptions;

type WritableOptions = SandboxOptions & { readOnly?: false };

interface Selected {
  sandbox?: string;
}

/** Arguments have their MCP spelling so callers can pass them on without translating them. */
export interface McpTools {
  accept: Selected &
    (
      | { branch: string; merge?: never; paths?: never }
      | {
          branch?: never;
          merge?: boolean;
          paths?: string[];
        }
    );
  create: Record<string, never>;
  diff: Selected & { only_list?: boolean; paths?: string[] };
  discard: Selected;
  edit: Selected & { new_text: string; old_text: string; path: string };
  logs: Selected & { format?: "json" | "otel" | "text" };
  read: Selected & { from_line?: number; lines?: number; path: string };
  /** Only with the option `vm`. Without `agreed_digest`, it answers what machines need and downloads nothing. */
  setup_vm: {
    agents?: MachineAgent[];
    agreed_digest?: string;
    without_homebrew?: boolean;
  };
  /** Only with the option `vm`. It lets the virtual machine stay on until `stop_vm`, or until the connection ends. */
  start_vm: Selected;
  /** Only with the option `vm`. */
  stop_vm: Selected;
  run: Selected & { command: string; cwd?: string; timeout_seconds?: number };
  write: Selected & { content: string; path: string };
}

interface InSandbox {
  sandbox: string;
}

/** Live event data. The saved log uses PurgatoryEvent and has a different lifetime. */
export interface McpEventData {
  "sandbox.accepted": InSandbox & { stays: boolean };
  "sandbox.changes_detected": InSandbox;
  "sandbox.created": InSandbox;
  "sandbox.discarded": InSandbox;
  "sandbox.policy_denied": InSandbox;
  "sandbox.process_exited": InSandbox & { status: number };
}

export type McpEventName = keyof McpEventData;

export interface McpEventOptions
  extends Selected, Pick<SubscribeOptions, "cursor" | "maxAgeMs" | "onGap"> {
  /** Let the SDK choose, or ask for one delivery mode. */
  delivery?: "poll" | "push";
}

export interface SandboxState extends InSandbox {
  logging: boolean;
  running: boolean;
}

export type SandboxView = "diff" | "logs" | "state";

const validId = (id: string) => /^[a-f0-9]{12}$/u.test(id);

/** The URI to pass to client.listen or client.readResource. */
export const resourceUri = (sandbox: string, view: SandboxView) => {
  if (!validId(sandbox)) {
    throw new TypeError("Expected a full sandbox id.");
  }

  return `purgatory://sandbox/${sandbox}/${view}`;
};

const isFlag = (value: unknown): value is boolean =>
  value === true || value === false;

const sandboxState = (sandbox: string, text: string) => {
  const value: unknown = JSON.parse(text);

  if (
    !(value instanceof Object) ||
    !("sandbox" in value) ||
    value.sandbox !== sandbox
  ) {
    throw new PurgatoryError("Unexpected sandbox state.", "unknown_answer");
  }

  if (!("logging" in value) || !("running" in value)) {
    throw new PurgatoryError("Incomplete sandbox state.", "unknown_answer");
  }

  if (!isFlag(value.logging) || !isFlag(value.running)) {
    throw new PurgatoryError(
      "Expected boolean logging and running flags.",
      "unknown_answer"
    );
  }

  return { sandbox, logging: value.logging, running: value.running };
};

const savedEvents = (sandbox: string, text: string) =>
  text
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const value: unknown = JSON.parse(line);

      if (!isEvent(value) || value.sandbox !== sandbox) {
        throw new PurgatoryError(
          "Unexpected sandbox log entry.",
          "unknown_answer"
        );
      }

      return value;
    });

export interface PurgatoryMcp<
  Available extends keyof McpTools = keyof McpTools,
> extends AsyncDisposable {
  /** The SDK client, including its standard notification handlers and listen method. */
  client: Client;
  /** Sends a tool call. Check isError on the result before relying on its content. */
  call: <Name extends Available>(
    name: Name,
    args: McpTools[Name],
    options?: CallToolRequestOptions
  ) => ReturnType<Client["callTool"]>;
  close: () => Promise<void>;
  /** A preview. Only call("diff", ...) in this connection can authorize call("accept", ...). */
  preview: (id: string) => Promise<string>;
  /** The newest complete entries that fit in the log resource. */
  logs: (id: string) => Promise<PurgatoryEvent[]>;
  state: (id: string) => Promise<SandboxState>;
  /** Starts a live subscription. Break out of the loop or call cancel() to stop. */
  subscribe: <Name extends McpEventName>(
    name: Name,
    options?: McpEventOptions
  ) => Promise<EventSubscription<McpEventData[Name]>>;
}

const SETUP_SECONDS = 3600;

const serverTimeoutWithGrace = (
  name: keyof McpTools,
  args: McpTools[keyof McpTools]
) => {
  const wished = "timeout_seconds" in args ? args.timeout_seconds : undefined;
  const seconds = name === "setup_vm" ? SETUP_SECONDS : wished;

  return (Math.min(seconds ?? 240, 86_400) + 60) * 1000;
};

const connection = (client: Client, events: EventsClientExtension) => {
  const read = async (id: string, view: SandboxView) => {
    const uri = resourceUri(id, view);
    const { contents } = await client.readResource({ uri });
    const [item] = contents;

    if (item?.uri !== uri || !("text" in item)) {
      throw new PurgatoryError(`Expected text for ${uri}.`, "unknown_answer");
    }

    return item.text;
  };

  const close = async () => {
    await client.close();
  };

  const server: PurgatoryMcp = {
    client,
    close,
    call: async (name, args, options) =>
      await client.callTool(
        { name, arguments: { ...args } },
        { timeout: serverTimeoutWithGrace(name, args), ...options }
      ),
    preview: async (id) => await read(id, "diff"),
    logs: async (id) => savedEvents(id, await read(id, "logs")),
    state: async (id) => sandboxState(id, await read(id, "state")),
    subscribe: async <Name extends McpEventName>(
      name: Name,
      { sandbox, ...options }: McpEventOptions = {}
    ) =>
      await events.subscribe<McpEventData[Name]>({
        ...options,
        name,
        arguments: sandbox === undefined ? {} : { sandbox },
      }),
    [Symbol.asyncDispose]: close,
  };

  return server;
};

type MachineTool = "setup_vm" | "start_vm" | "stop_vm";

interface Connect {
  (options: WritableOptions & { vm: true }): Promise<PurgatoryMcp>;
  (
    options?: WritableOptions
  ): Promise<PurgatoryMcp<Exclude<keyof McpTools, MachineTool>>>;
  (options: McpOptions): Promise<PurgatoryMcp<"diff" | "logs" | "read">>;
}

/** Opens a local stdio connection. Closing it leaves the sandboxes available for review. */
export const connectPurgatoryMcp: Connect = async (
  options: McpOptions = {}
) => {
  const events = new EventsClientExtension();

  const client = new Client(
    { name: "purgatory", version: "1" },
    {
      extensions: [events],
      versionNegotiation: { mode: "auto" },
    }
  );

  const access =
    options.readOnly === true
      ? { args: ["--read-only"], env: {} }
      : accessFor(options);

  const args = [
    "mcp",
    ...access.args,
    ...(options.readOnly === true ? [] : newSandboxArguments(options)),
  ];

  const ssh =
    options.readOnly !== true &&
    options.auth?.some((login) => login === "ssh" || login === "ssh-push");

  const env: StdioServerParameters["env"] = { ...access.env };

  if (ssh === true) {
    for (const key of ["SSH_AUTH_SOCK", "GIT_SSH_COMMAND"]) {
      const value = process.env[key];

      if (value !== undefined) {
        env[key] ??= value;
      }
    }
  }

  const transport = new StdioClientTransport({
    args,
    env,
    command: programOf(options),
    cwd: folderOf(options),
  });

  try {
    await client.connect(transport);

    return connection(client, events);
  } catch (error) {
    await transport.close();
    throw error;
  }
};
