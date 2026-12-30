import { once } from "node:events";
import type { Readable, Writable } from "node:stream";

import { call, untilEnded } from "./call.ts";
import { acceptChanges, readChanges } from "./changes.ts";
import type { AcceptOptions, Changes } from "./changes.ts";
import {
  accessFor,
  commandsIn,
  finish,
  keepUnread,
  statusOf,
} from "./commands.ts";
import type {
  Command,
  CommandOptions,
  MachineAccess,
  SandboxOptions,
} from "./commands.ts";
import { follow } from "./events.ts";
import type { EventKind, EventOf, FollowOptions } from "./events.ts";
import { discardPlace, findPlace, makePlace, requirePlace } from "./folders.ts";
import type { SandboxPlace } from "./folders.ts";

export interface RunOptions extends CommandOptions {
  /** What the command reads from its input. */
  input?: string | Uint8Array;
}

/** What a command answered. */
export interface RunResult {
  /** 125 when Purgatory couldn't start the command, and 128 plus the number of the signal that ended it. */
  exitCode: number;
  stderr: string;
  stdout: string;
}

/** What a command writes, as text. It is also there after the command ended. */
export interface OutputText extends Readable {
  [Symbol.asyncIterator]: () => NodeJS.AsyncIterator<string>;
}

/** A command that runs. */
export interface RunningCommand {
  /** Resolves when it ends, with the same numbers as in `RunResult`. */
  exitCode: Promise<number>;
  /** Asks it to end. */
  kill: (signal?: "SIGHUP" | "SIGINT" | "SIGTERM") => void;
  stderr: OutputText;
  stdin: Writable;
  stdout: OutputText;
}

/**
 * A copy of the project in which commands run. It stays until you accept or discard it, also after your app ends. With
 * `await using`, it is discarded at the end of the block.
 */
export interface Sandbox extends AsyncDisposable, SandboxPlace {
  /**
   * Copies the changes that you read into the project, and deletes the sandbox. It takes what `changes` answered, or only
   * its `digest`, and rejects when a command changed something since then. With `paths`, the sandbox stays with the other
   * changes. It also stays when there are commits left in it.
   */
  accept: (
    read: Pick<Changes, "digest">,
    options?: AcceptOptions
  ) => Promise<void>;
  /** Reads what the commands changed. */
  changes: () => Promise<Changes>;
  /** Ends the commands and the virtual machine that you started here, and deletes the sandbox with its changes. */
  discard: () => Promise<void>;
  /**
   * Tells what happened in the sandbox since its beginning, and what happens until it is gone. Leave the loop or abort the
   * `signal` to end it. It needs the log, which is on unless the settings or the option `log` turn it off.
   */
  events: <Kind extends EventKind = EventKind>(
    options?: FollowOptions<Kind>
  ) => AsyncGenerator<EventOf<Kind>, void, undefined>;
  /** Runs a command and collects what it writes. A command that fails doesn't reject. */
  run: (command: Command, options?: RunOptions) => Promise<RunResult>;
  /** Starts a command, for example a server or an agent, and gives you its input and output while it runs. */
  spawn: (
    command: Command,
    options?: CommandOptions
  ) => Promise<RunningCommand>;
  /**
   * Lets the virtual machine of a sandbox with `vm` stay on until you call `stopMachine`, or until your app ends. Then up to 32
   * commands can run at once, and what they leave in the background goes on. Everything in the machine shares what it gets here, and a command that asks
   * for more ends with the exit code 125. `accept` rejects with the code `still_running` while the machine is on.
   */
  startMachine: (more?: MachineAccess) => Promise<void>;
  /** Turns off the virtual machine with everything that runs in it. The files stay. Read the changes again before `accept`. */
  stopMachine: () => Promise<void>;
}

const sandboxAt = (options: SandboxOptions, place: SandboxPlace) => {
  const { id } = place;
  const commands = commandsIn(options, id);

  let isOn = false;

  const stopMachine = async () => {
    await call(options, ["vm", "stop", id]);
    isOn = false;
  };

  const discard = async () => {
    await commands.stop();

    if (isOn && (await findPlace(options, id)) !== undefined) {
      await stopMachine();
    }

    await discardPlace(options, id);
  };

  const sandbox: Sandbox = {
    ...place,
    accept: async ({ digest }, how = {}) => {
      await acceptChanges(options, id, digest, how);
    },
    changes: async () => await readChanges(options, id),
    discard,
    events: (wish) => follow(options, id, wish),
    run: async (command, { input, ...only } = {}) => {
      const ran = await finish(commands.start(command, only), input);

      return { ...ran, stdout: ran.stdout.toString() };
    },
    spawn: async (command, only) => {
      const child = commands.start(command, only);
      const stdout = keepUnread(child.stdout);
      const stderr = keepUnread(child.stderr);
      await once(child, "spawn");

      const untilStatus = async () => {
        await untilEnded(child);

        return statusOf(child);
      };

      return {
        stderr,
        stdout,
        exitCode: untilStatus(),
        kill: (signal) => {
          child.kill(signal);
        },
        stdin: child.stdin,
      };
    },
    startMachine: async (more) => {
      const { args, env } = accessFor({ ...options, env: {} }, more);
      await call(
        options,
        ["vm", "start", id, `--with=${process.pid}`, ...args],
        env
      );
      isOn = true;
    },
    stopMachine,
    [Symbol.asyncDispose]: discard,
  };

  return sandbox;
};

/** Copies the project into a new sandbox. */
export const createSandbox = async (options: SandboxOptions = {}) =>
  sandboxAt(options, await makePlace(options));

/** Goes on in a sandbox that is there, by its id or the beginning of it. */
export const openSandbox = async (id: string, options: SandboxOptions = {}) =>
  sandboxAt(options, await requirePlace(options, id));
