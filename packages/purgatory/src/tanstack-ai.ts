import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { once } from "node:events";
import path from "node:path";

import { defineChatMiddleware } from "@tanstack/ai";
import {
  createExecBackedGit,
  DEFAULT_WORKSPACE_ROOT,
  getSandbox,
  nodeHttpBridgeProvisioner,
  provideToolBridgeProvisioner,
  SandboxCapability,
  ToolBridgeProvisionerCapability,
  UnsupportedCapabilityError,
} from "@tanstack/ai-sandbox";
import type {
  SandboxCapabilities,
  SandboxFs,
  SandboxHandle,
  SandboxProcess,
  SandboxProvider,
} from "@tanstack/ai-sandbox";

import { PurgatoryError, untilEnded } from "./call.ts";
import { commandsIn, finish, keepUnread, statusOf } from "./commands.ts";
import type {
  Command,
  CommandOptions,
  Commands,
  SandboxOptions,
} from "./commands.ts";
import { discardPlace, findPlace, isOutside, makePlace } from "./folders.ts";
import type { SandboxPlace } from "./folders.ts";
import { takeApart } from "./take-apart.ts";
import { watchTree } from "./watch.ts";

const PROVIDER = "purgatory";

interface Opened {
  commands: Commands;
  watchers: Set<() => void>;
}

const bridgePorts = new WeakMap<SandboxHandle, Set<number>>();

// WARNING: Purgatory can't stop its command when it is killed itself, so only these signals reach it.
const isGentle = (signal: NodeJS.Signals | number | undefined) =>
  ["SIGHUP", "SIGINT", "SIGTERM", 1, 2, 15].includes(signal ?? "");

type Run = (
  command: Command,
  only?: CommandOptions
) => ChildProcessWithoutNullStreams;

const writeOrEnd = async (
  child: ChildProcessWithoutNullStreams,
  data: string | Uint8Array
) => {
  const { promise, resolve } = Promise.withResolvers<null>();

  child.stdin.write(data, () => {
    resolve(null);
  });

  await promise;
};

const unlessAborted = async <Result>(
  work: Promise<Result>,
  signal: AbortSignal | undefined
) => {
  if (!signal) {
    return await work;
  }

  const { promise, reject } = Promise.withResolvers<never>();

  const stop = () => {
    reject(signal.reason);
  };

  signal.addEventListener("abort", stop, { once: true });

  try {
    return await Promise.race([work, promise]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
};

interface Asked<Question, Answer> {
  question: Question;
  settle: (answer: Answer | Promise<Answer>) => void;
}

// WARNING: Each changed file asks several things, so a process for each question would let a command flood the host with them.
const answerTogether = <Question, Answer>(
  most: number,
  answerAll: (questions: Question[]) => Promise<Answer[]>
) => {
  const asked: Asked<Question, Answer>[] = [];
  let isAnswering = false;

  const answerNext = async () => {
    await Promise.resolve();
    const now = asked.splice(0, most);

    if (now.length === 0) {
      isAnswering = false;

      return;
    }

    const answers = answerAll(now.map(({ question }) => question));

    const answerTo = async (index: number) => {
      const all = await answers;
      const answer = all[index];

      if (answer === undefined) {
        throw new Error(`${PROVIDER}: a question got no answer`);
      }

      return answer;
    };

    for (const [index, { settle }] of now.entries()) {
      settle(answerTo(index));
    }

    await answers.catch(() => null);
    await answerNext();
  };

  return async (question: Question) => {
    const { promise, resolve: settle } = Promise.withResolvers<Answer>();
    asked.push({ question, settle });

    if (!isAnswering) {
      isAnswering = true;
      void answerNext();
    }

    return await promise;
  };
};

const LIST = `find "$1/" -mindepth 1 -maxdepth 1 \\( \\
  -type d -exec printf 'd%s\\0' {} + -o -exec printf 'f%s\\0' {} + \\)`;

const RENAME = `
if [ -d "$2" ]; then echo "$2 is a folder" >&2; exit 1; fi
exec mv -f -- "$1" "$2"`;

const WRITE = `mkdir -p -- "\${1%/*}" && exec cat > "$1"`;

const EXIST = `exec /usr/bin/xargs -0 /bin/sh -c '
for at; do if [ -e "$at" ]; then printf y; else printf n; fi; done' sh`;

const FILES_AT_ONCE = 10_000;

const GIT_READS =
  /^git (?:diff|show|check-ignore)(?: -q| --|[ :]'(?:[^']|'\\'')*')+$/u;

const EACH = `
at=$(mktemp -d "$TMPDIR/git.XXXXXX") || exit
trap 'rm -rf "$at"' EXIT
for command; do
  (eval "$command") > "$at/out" 2> "$at/err" < /dev/null
  echo $? $(wc -c < "$at/out") $(wc -c < "$at/err")
  cat "$at/out" "$at/err"
done`;

const GIT_READS_AT_ONCE = 50;

const LONGEST_FILE_WORK_MS = 120_000;
const EVENTS_TOGETHER_MS = 100;

const filesOf = (
  run: Run,
  locate: (at: string) => string,
  watchers: Set<() => void>
) => {
  const attempt = async (
    command: Command,
    options: { signal?: AbortSignal } | undefined,
    input?: string | Uint8Array
  ) => {
    const limit = AbortSignal.timeout(LONGEST_FILE_WORK_MS);
    const signal = AbortSignal.any([limit, options?.signal ?? limit]);
    const ran = await finish(run(command, { signal }), input);

    if (ran.exitCode !== 0) {
      throw new PurgatoryError(`${PROVIDER}: ${ran.stderr}`);
    }

    return ran.stdout;
  };

  const script = (body: string, ...paths: string[]) =>
    ["/bin/sh", "-c", body, "sh", ...paths.map(locate)] satisfies Command;

  const doesExist = answerTogether(FILES_AT_ONCE, async (paths: string[]) => {
    const input = paths.map((at) => `${at}\0`).join("");
    const found = await attempt(script(EXIST), undefined, input);

    if (found.length !== paths.length) {
      throw new Error(`${PROVIDER}: can't tell which files exist`);
    }

    return Array.from(found, (answer) => String.fromCodePoint(answer) === "y");
  });

  const files: SandboxFs = {
    exists: async (at, options) => {
      options?.signal?.throwIfAborted();

      return await unlessAborted(doesExist(locate(at)), options?.signal);
    },
    list: async (at, options) => {
      const found = await attempt(script(LIST, at), options);

      return found
        .toString()
        .split("\0")
        .filter((entry) => entry !== "")
        .map((entry) => {
          const name = path.basename(entry);

          return {
            name,
            path: path.posix.join(at, name),
            type: entry.startsWith("d") ? "dir" : "file",
          };
        });
    },
    mkdir: async (at, options) => {
      await attempt(["/bin/mkdir", "-p", "--", locate(at)], options);
    },
    read: async (at, options) => {
      const bytes = await attempt(["/bin/cat", "--", locate(at)], options);

      return bytes.toString();
    },
    readBytes: async (at, options) =>
      await attempt(["/bin/cat", "--", locate(at)], options),
    remove: async (at, options) => {
      await attempt(["/bin/rm", "-rf", "--", locate(at)], options);
    },
    rename: async (from, to, options) => {
      await attempt(script(RENAME, from, to), options);
    },
    watch: async (at, onEvent) => {
      const changed = new Map<string, "change" | "rename">();

      const tell = () => {
        const events = [...changed];
        changed.clear();

        for (const [name, type] of events) {
          onEvent({ path: path.posix.join(at, name), type });
        }
      };

      const { listens, stop: close } = watchTree(locate(at), (type, name) => {
        if (changed.size === 0) {
          setTimeout(tell, EVENTS_TOGETHER_MS);
        }

        changed.set(name, type);
      });

      watchers.add(close);
      await listens;

      return {
        stop: async () => {
          watchers.delete(close);
          close();
          tell();
          await Promise.resolve();
        },
      };
    },
    write: async (at, data, options) => {
      await attempt(script(WRITE, at), options, data);
    },
  };

  return files;
};

/**
 * Runs the agents of TanStack AI in Purgatory. A sandbox starts with a copy of the project, so give the workspace the
 * source `{ type: "none" }`. The changes stay in the sandbox: review them with `purgatory diff` and `purgatory accept` before
 * it is destroyed.
 */
export const purgatorySandbox = (options: Omit<SandboxOptions, "vm">) => {
  const { allow = [], listen = [] } = options;
  const opened = new Map<string, Opened>();

  const capabilities: SandboxCapabilities = {
    backgroundProcesses: true,
    durableFilesystem: true,
    env: true,
    exec: true,
    fork: false,
    fs: true,
    killableProcesses: true,
    networkPolicy: false,
    ports: listen.length > 0,
    snapshots: false,
    writableStdin: true,
  };

  const destroy = async (id: string) => {
    const known = opened.get(id);
    opened.delete(id);

    for (const close of known?.watchers ?? []) {
      close();
    }

    await known?.commands.stop();
    await discardPlace(options, id);
  };

  const open = (
    { id, path: project }: SandboxPlace,
    given: Record<string, string> = {}
  ) => {
    const variables = new Map(Object.entries(given));
    const ports = new Set<number>();

    const { commands, watchers } = opened.get(id) ?? {
      commands: commandsIn(options, id),
      watchers: new Set(),
    };

    opened.set(id, { commands, watchers });

    const locate = (at: string) => {
      const inside = path.posix.relative(DEFAULT_WORKSPACE_ROOT, at);

      return path.isAbsolute(at) && isOutside(inside)
        ? at
        : path.join(project, path.isAbsolute(at) ? inside : at);
    };

    const run: Run = (command, { cwd = ".", env, ...only } = {}) =>
      commands.start(command, {
        ...only,
        allow: [...ports].map((port) => `localhost:${port}` as const),
        cwd: path.relative(project, locate(cwd)) || ".",
        env: { ...Object.fromEntries(variables), ...env },
      });

    const exec: SandboxProcess["exec"] = async (command, only) => {
      const ran = await finish(run(command, only));

      return { ...ran, stdout: ran.stdout.toString() };
    };

    const readGit = answerTogether(
      GIT_READS_AT_ONCE,
      async (lines: string[]) => {
        const signal = AbortSignal.timeout(LONGEST_FILE_WORK_MS);
        const command: Command = ["/bin/sh", "-c", EACH, "sh", ...lines];
        const ran = await finish(run(command, { signal })).catch(() => null);
        signal.throwIfAborted();
        const ended = takeApart(ran?.stdout ?? Buffer.alloc(0));

        return ended.length === lines.length && ran?.exitCode === 0
          ? ended
          : await Promise.all(
              lines.map(async (line) => await exec(line, { signal }))
            );
      }
    );

    const process: SandboxProcess = {
      exec: async (command, wish = {}) => {
        const isPlain = !wish.env && !wish.signal;
        const isAtTop = locate(wish.cwd ?? project) === project;

        return isPlain && isAtTop && GIT_READS.test(command)
          ? await readGit(command)
          : await exec(command, wish);
      },
      spawn: async (command, only) => {
        const child = run(command, only);
        const stdout = keepUnread(child.stdout);
        const stderr = keepUnread(child.stderr);
        await once(child, "spawn");

        return {
          stderr,
          stdout,
          kill: async (wanted) => {
            child.kill(isGentle(wanted) ? wanted : "SIGTERM");
            await Promise.resolve();
          },
          pid: child.pid ?? 0,
          stdin: {
            end: async () => {
              child.stdin.end();
              await Promise.resolve();
            },
            write: async (data) => {
              await writeOrEnd(child, data);
            },
          },
          wait: async () => {
            await untilEnded(child);

            return statusOf(child);
          },
        };
      },
    };

    const handle: SandboxHandle = {
      capabilities,
      id,
      process,
      destroy: async () => {
        await destroy(id);
      },
      env: {
        set: async (added) => {
          for (const [name, value] of Object.entries(added)) {
            variables.set(name, value);
          }

          await Promise.resolve();
        },
      },
      fs: filesOf(run, locate, watchers),
      git: createExecBackedGit(process, project),
      ports: {
        connect: async (port) => {
          await Promise.resolve();

          if (!listen.includes(port)) {
            throw new UnsupportedCapabilityError(PROVIDER, `ports (${port})`);
          }

          return { url: `http://127.0.0.1:${port}` };
        },
      },
      provider: PROVIDER,
      workspaceRoot: project,
    };

    bridgePorts.set(handle, ports);

    return handle;
  };

  const provider: SandboxProvider = {
    capabilities: () => capabilities,
    create: async ({ env, policy, signal }) => {
      const fileWrite = policy?.capabilities?.fileWrite ?? policy?.default;
      const network = policy?.capabilities?.network ?? policy?.default;

      if (
        fileWrite === "deny" ||
        (network === "deny" && allow.length + listen.length > 0)
      ) {
        throw new Error(
          `${PROVIDER}: the policy denies what the provider allows. Purgatory follows only the provider's own options.`
        );
      }

      signal?.throwIfAborted();
      const sandbox = await makePlace(options);

      if (signal?.aborted === true) {
        await discardPlace(options, sandbox.id);
        signal.throwIfAborted();
      }

      return open(sandbox, env);
    },
    destroy: async ({ id }) => {
      await destroy(id);
    },
    name: PROVIDER,
    resume: async ({ id, signal }) => {
      signal?.throwIfAborted();
      const sandbox = await findPlace(options, id);

      return sandbox === undefined ? null : open(sandbox);
    },
  };

  return provider;
};

/**
 * Lets an agent in the sandbox call the tools of the app. TanStack AI serves them on a local port, and only the
 * sandbox of the same run gets to that port. Add it after `withSandbox()`.
 */
export const withPurgatoryBridge = defineChatMiddleware({
  name: "purgatory-bridge",
  provides: [ToolBridgeProvisionerCapability],
  requires: [SandboxCapability],
  setup: (run) => {
    provideToolBridgeProvisioner(run, {
      provision: async (tools, options) => {
        const bridge = await nodeHttpBridgeProvisioner.provision(
          tools,
          options
        );

        const ports = bridgePorts.get(getSandbox(run));
        const port = Number(new URL(bridge.url).port);
        ports?.add(port);

        return {
          ...bridge,
          close: async () => {
            ports?.delete(port);
            await bridge.close();
          },
        };
      },
    });
  },
});
