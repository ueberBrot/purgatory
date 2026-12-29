import { spawn } from "node:child_process";
import { once } from "node:events";

import { folderOf, holds, PurgatoryError, programOf } from "./call.ts";
import type { PurgatoryProject } from "./call.ts";

interface OfSandbox {
  sandbox: string;
  /** In UTC, as in RFC 3339. */
  time: string;
}

interface OfRun extends OfSandbox {
  /** Tells the commands of a sandbox apart, since several can run at once. */
  run: string;
}

/** Something that happened in a sandbox. */
export type PurgatoryEvent =
  | (OfSandbox & { event: "created"; project: string })
  | (OfSandbox & {
      edited: boolean;
      event: "file_changed";
      /** Relative to the sandbox copy. File contents are never logged here. */
      path: string;
    })
  | (OfRun & {
      allow: string[];
      command: string[];
      cwd: string;
      /** The names of the variables, without their values. */
      env: string[];
      event: "started";
      listen: number[];
    })
  | (OfRun & {
      event: "output";
      stream: "stderr" | "stdout" | "terminal";
      /** Only in the log of a sandbox with `logOutput`. */
      text: string;
    })
  | (OfRun & {
      event: "blocked";
      /** Comes as soon as the command asks for it, and once for each host. */
      host: string;
    })
  | (OfRun & {
      /** All hosts that were blocked while the command ran. */
      blocked: string[];
      event: "ended";
      /** How many bytes of output are missing, because the log is too long. */
      left_out?: number;
      /** Whether the command was blocked at more hosts than `blocked` names. */
      more_blocked?: boolean;
      /** How long the command ran. */
      ms: number;
      /** Those of `blocked` that lead to this machine or its network, so that no `allow` helps. */
      not_public?: string[];
      /** The exit status. */
      status: number;
    })
  | (OfRun & {
      /** The other side, and what git wanted there. */
      call: string;
      event: "ssh";
      refused: boolean;
    })
  | (OfSandbox & {
      /** The branch that they went to, instead of the files of the project. */
      branch?: string;
      changes: number;
      event: "accepted";
      /** Whether the sandbox is still there, with other changes or with commits. */
      stays: boolean;
    })
  | (OfSandbox & { event: "discarded" });

/** The kinds of events, such as `blocked`. */
export type EventKind = PurgatoryEvent["event"];

/** The event of this kind. */
export type EventOf<Kind extends EventKind> = Extract<
  PurgatoryEvent,
  { event: Kind }
>;

export interface FollowOptions<Kind extends EventKind = EventKind> {
  /** Tells only events of these kinds. */
  only?: readonly Kind[];
  /** Ends the loop. */
  signal?: AbortSignal;
}

const EVENTS = {
  accepted: ["changes", "stays"],
  blocked: ["host", "run"],
  created: ["project"],
  discarded: [],
  ended: ["blocked", "ms", "run", "status"],
  file_changed: ["edited", "path"],
  output: ["run", "stream", "text"],
  ssh: ["call", "refused", "run"],
  started: ["allow", "command", "cwd", "env", "listen", "run"],
} satisfies { [E in PurgatoryEvent as E["event"]]: (keyof E)[] };

export const isEvent = (value: unknown): value is PurgatoryEvent =>
  value instanceof Object &&
  "event" in value &&
  Object.entries(EVENTS).some(
    ([event, fields]) =>
      event === value.event && holds(value, ["sandbox", "time", ...fields])
  );

const isWanted = <Kind extends EventKind>(
  event: PurgatoryEvent,
  only: readonly Kind[] | undefined
): event is EventOf<Kind> =>
  only === undefined || only.some((kind) => kind === event.event);

export const follow = async function* follow<Kind extends EventKind>(
  options: PurgatoryProject,
  id: string | undefined,
  { only, signal }: FollowOptions<Kind> = {}
) {
  const child = spawn(
    programOf(options),
    ["logs", ...(id === undefined ? [] : [id]), "--follow", "--json"],
    { cwd: folderOf(options), stdio: ["ignore", "pipe", "pipe"] }
  );

  const { promise: closed, resolve: close } = Promise.withResolvers<null>();
  let complaint = "";
  let rest = "";

  const isAborted = () => signal?.aborted === true;

  const stop = () => {
    child.kill();
  };

  child.once("close", () => {
    close(null);
  });
  // WARNING: Without this listener, a signal that can't be sent ends the whole app.
  child.on("error", () => {
    close(null);
  });
  child.stderr.setEncoding("utf-8").on("data", (part: string) => {
    complaint += part;
  });

  await once(child, "spawn");
  signal?.addEventListener("abort", stop);

  if (isAborted()) {
    stop();
  }

  try {
    for await (const part of child.stdout.setEncoding("utf-8")) {
      const lines = `${rest}${part}`.split("\n");
      rest = lines.pop() ?? "";

      for (const line of lines) {
        if (isAborted()) {
          return;
        }

        const event: unknown = JSON.parse(line);

        if (isEvent(event) && isWanted(event, only)) {
          yield event;
        }
      }
    }

    await closed;
  } finally {
    signal?.removeEventListener("abort", stop);
    stop();
    await closed;
  }

  if (child.exitCode !== 0 && !isAborted()) {
    throw new PurgatoryError(complaint);
  }
};

/**
 * Tells what happens in all sandboxes from now on. Leave the loop or abort the `signal` to end it. It needs the log, which
 * is on unless the settings or the option `log` turn it off.
 */
export const followEvents = <Kind extends EventKind = EventKind>(
  options: PurgatoryProject = {},
  wish: FollowOptions<Kind> = {}
) => follow(options, undefined, wish);
