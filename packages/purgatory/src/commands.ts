import { spawn } from "node:child_process";
import type {
  ChildProcess,
  ChildProcessWithoutNullStreams,
} from "node:child_process";
import { once } from "node:events";
import { constants } from "node:os";
import { PassThrough, pipeline } from "node:stream";
import type { Readable } from "node:stream";
import {
  setTimeout as sleep,
  setImmediate as untilRead,
} from "node:timers/promises";

import { PurgatoryError, outputOf, programOf, untilEnded } from "./call.ts";
import type { PurgatoryProject } from "./call.ts";

/** The names that stand for all hosts of a service, and `internet` for every host. */
export type HostGroup =
  | "claude"
  | "codex"
  | "github"
  | "go"
  | "internet"
  | "npm"
  | "python"
  | "rust";

/** A group, a host such as `example.com` or `*.example.com`, a local port, or `localhost` for all of these. */
export type Allowed =
  | HostGroup
  | "localhost"
  | `localhost:${number}`
  | `${string}.${string}`;

/**
 * A login of yours that commands may use. `codex` lends your ChatGPT login and allows its hosts. `ssh` lets git fetch from
 * the project's SSH remotes, and `ssh-push` also lets it push new branches there. Your keys stay outside.
 */
export type Login = "codex" | "ssh" | "ssh-push";

/** The keys whose hosts Purgatory knows, by the names of their variables. */
export type KnownKeyName =
  | "ANTHROPIC_API_KEY"
  | "CLAUDE_CODE_OAUTH_TOKEN"
  | "CODEX_API_KEY"
  | "DEEPSEEK_API_KEY"
  | "GEMINI_API_KEY"
  | "GH_TOKEN"
  | "GITHUB_TOKEN"
  | "GROQ_API_KEY"
  | "MISTRAL_API_KEY"
  | "NPM_TOKEN"
  | "OPENAI_API_KEY"
  | "OPENROUTER_API_KEY"
  | "XAI_API_KEY";

export interface KnownKey {
  /**
   * The only header that gets the key, such as `X-Team-Key`. By default, these are the usual ones, such as `Authorization` and
   * `X-Api-Key`.
   */
  header?: string;
  /** The hosts that get the key instead of the usual ones. */
  hosts?: readonly `${string}.${string}`[];
  name: KnownKeyName;
  /** The key itself. By default the variable of this name in `process.env`, or the key from `purgatory key set`. */
  value?: string;
}

export interface OtherKey extends Omit<KnownKey, "name"> {
  /** The hosts that get the key, such as `api.example.com`. Commands may also reach them. */
  hosts: readonly `${string}.${string}`[];
  /** The variable that the commands read it from. */
  name: string;
}

/** A key that commands use without seeing it. A name is enough when Purgatory knows the hosts, and any other key has `hosts`. */
export type Key = KnownKey | KnownKeyName | OtherKey;

/** What commands get and may reach. */
export interface Access {
  /** The hosts and local ports that they may reach. Without any, they have no network. */
  allow?: readonly Allowed[];
  /** The logins of yours that they may use. */
  auth?: readonly Login[];
  /**
   * Their variables. `undefined` leaves one out. `HOME` is always the sandbox's own. So are the temp folder and the proxy,
   * such as `TMPDIR` and `NO_PROXY`, unless the value differs from the one in `process.env`. Others on this machine can see
   * such a value, a different `PATH`, and what changes how programs load code, such as `LD_LIBRARY_PATH` and
   * `NODE_OPTIONS`, but no other ones.
   */
  env?: Readonly<Record<string, string | undefined>>;
  /**
   * Keys and tokens that they use without seeing them. In the sandbox, the variable of a key holds a placeholder. Purgatory
   * puts the real key into the headers of requests to its hosts, and nowhere else.
   */
  keys?: readonly Key[];
  /** The ports that they may serve on, such as a dev server's. */
  listen?: readonly number[];
  /** Lets macOS check certificates, for programs that need it. */
  macosCertificates?: boolean;
}

/** Counts for every command of a sandbox. A command can get more, but not less. */
export interface SandboxOptions extends Access, PurgatoryProject {
  /** Whether to log what happens to a new sandbox, for `purgatory logs`. By default, the user's settings decide. */
  log?: boolean;
  /** Whether the log of a new sandbox also holds what the commands write. That can contain secrets. */
  logOutput?: boolean;
  /**
   * Gives a new sandbox a Linux virtual machine, and runs all its commands there, one at a time unless you call `startMachine`. It needs `setUpMachines` or
   * `purgatory vm setup` once, or else rejects with the code `vm_not_ready`. Logins for SSH, `localhost` without a port, and
   * `macosCertificates` do not work there.
   */
  vm?: boolean;
}

/**
 * Options that you use in several places. TypeScript checks them here and keeps what they say, so that you can pass them on
 * or spread them without a type of your own.
 */
export const sandboxOptions = <const Options extends SandboxOptions>(
  options: Options
) => options;

/** A line for `/bin/sh`, or a program with its arguments, which no shell reads. */
export type Command = string | readonly [program: string, ...args: string[]];

/** What only this command gets, on top of what the sandbox allows. */
export interface CommandOptions extends Access {
  /** The folder to start in, relative to the top of the project. */
  cwd?: string;
  /** `false` keeps what this command writes out of the log. */
  logOutput?: boolean;
  /** Ends the command, for example `AbortSignal.timeout(60_000)`. */
  signal?: AbortSignal;
}

/** What everything in a virtual machine gets that stays on, on top of what the sandbox allows. */
export type MachineAccess = Omit<Access, "env" | "macosCertificates">;

const PURGATORYS_OWN =
  /^(?:TMPDIR|TMP|TEMP|CLAUDE_CODE_TMPDIR|XDG_RUNTIME_DIR|HTTPS?_PROXY|https?_proxy|NO_PROXY|no_proxy|NODE_USE_ENV_PROXY)$/u;

const LOADS_CODE =
  /^(?:LD_.*|DYLD_.*|GCONV_PATH|LOCPATH|GLIBC_TUNABLES|NODE_OPTIONS|NODE_PATH)$/u;

// WARNING: Everyone on this machine can read arguments, so only what would change Purgatory itself goes there.
const changesPurgatory = (name: string) =>
  name === "PATH" || PURGATORYS_OWN.test(name) || LOADS_CODE.test(name);

export const forCommand = (given: NonNullable<Access["env"]>) =>
  Object.fromEntries(
    Object.entries(given).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        entry[0] !== "HOME" &&
        !(PURGATORYS_OWN.test(entry[0]) && entry[1] === process.env[entry[0]])
    )
  );

const each = (
  option: string,
  ...lists: (readonly (number | string)[] | undefined)[]
) =>
  [...new Set(lists.flatMap((list) => list ?? []))].flatMap((value) => [
    option,
    String(value),
  ]);

const wordsOf = (command: Command) =>
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The two forms of a command differ in nothing else.
  typeof command === "string" ? ["/bin/sh", "-c", command] : command;

const keysOf = (...lists: Access[]) => {
  const keys = lists
    .flatMap((list) => list.keys ?? [])
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- The two forms of a key differ in nothing else.
    .map((key) => (typeof key === "string" ? { name: key } : key));

  return [...new Map(keys.map((key) => [key.name, key] as const)).values()];
};

export const accessFor = (always: Access, only: CommandOptions = {}) => {
  const given = Object.entries(forCommand({ ...always.env, ...only.env }));
  const keys = keysOf(always, only);

  const args = [
    ...each("--allow", always.allow, only.allow),
    ...each("--auth", always.auth, only.auth),
    ...each(
      "--key",
      keys.map(
        ({ header, hosts, name }) =>
          name +
          (header === undefined ? "" : `:${header}`) +
          (hosts === undefined ? "" : `@${hosts.join(",")}`)
      )
    ),
    ...each("--listen", always.listen, only.listen),
    ...(always.macosCertificates === true || only.macosCertificates === true
      ? ["--macos-certificates"]
      : []),
    ...(only.logOutput === false ? ["--no-log-output"] : []),
    ...given.flatMap(([name, value]) => [
      "--env",
      changesPurgatory(name) && value !== process.env[name]
        ? `${name}=${value}`
        : name,
    ]),
  ];

  const variables = given.filter(
    ([name, value]) => !changesPurgatory(name) || value === process.env[name]
  );

  const values = keys.flatMap(({ name, value = process.env[name] }) =>
    value === undefined ? [] : [[name, value] as const]
  );

  const env = Object.fromEntries([...variables, ...values]);

  return { args, env };
};

export const execCall = (
  always: SandboxOptions,
  id: string,
  command: Command,
  only: CommandOptions = {}
) => {
  const access = accessFor(always, only);

  const args = [
    "exec",
    id,
    ...access.args,
    "--cwd",
    only.cwd ?? ".",
    "--",
    ...wordsOf(command),
  ];

  return {
    args,
    env: { ...process.env, ...access.env },
    program: programOf(always),
  };
};

export const statusOf = ({ exitCode, signalCode }: ChildProcess) =>
  exitCode ?? 128 + (signalCode === null ? 0 : constants.signals[signalCode]);

const LAST_OUTPUT_MS = 1000;

const closeOutput = async (child: ChildProcessWithoutNullStreams) => {
  await untilEnded(child);
  await sleep(LAST_OUTPUT_MS, undefined, { ref: false });
  // WARNING: After a busy phase, Node.js runs timers before it reads, so output would get lost without this.
  await untilRead();
  child.stdout.destroy();
  child.stderr.destroy();
};

export const finish = async (
  child: ChildProcessWithoutNullStreams,
  input: string | Uint8Array = ""
) => {
  child.stdin.end(input);
  const ended = Promise.race([once(child, "close"), closeOutput(child)]);

  try {
    const output = await outputOf(child, ended);

    return { ...output, exitCode: statusOf(child) };
  } catch (error) {
    // WARNING: Whoever goes on before the end finds the sandbox busy. A program that did not start has no process to wait for.
    if (child.pid !== undefined) {
      await untilEnded(child);
    }

    throw error;
  }
};

// WARNING: Node.js throws away what nobody has read when the process ends.
export const keepUnread = (output: Readable) =>
  pipeline(output, new PassThrough(), () => {
    output.destroy();
  }).setEncoding("utf-8");

export const commandsIn = (always: SandboxOptions, id: string) => {
  const running = new Set<ChildProcess>();
  let isGone = false;

  return {
    start: (command: Command, only: CommandOptions = {}) => {
      // WARNING: What starts after `stop` would keep the sandbox from being deleted.
      if (isGone) {
        throw new PurgatoryError(
          `purgatory: the sandbox ${id} is gone`,
          "unknown_sandbox"
        );
      }

      const { args, env, program } = execCall(always, id, command, only);
      const child = spawn(program, args, { env, signal: only.signal });
      running.add(child);
      child.once("close", () => {
        running.delete(child);
      });
      // WARNING: Without this listener, an abort ends the whole app.
      child.on("error", () => {
        child.stdin.destroy();
      });
      child.stdin.on("error", () => {
        child.stdin.destroy();
      });

      return child;
    },
    stop: async () => {
      isGone = true;

      await Promise.all(
        [...running].map(async (child) => {
          child.kill();
          await untilEnded(child);
        })
      );
    },
  };
};

export type Commands = ReturnType<typeof commandsIn>;
