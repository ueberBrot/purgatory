import {
  createSandbox,
  followEvents as follow,
  listSandboxes as list,
  openSandbox,
} from "@ueberbrot/purgatory";
import type {
  AcceptOptions,
  Sandbox as Base,
  Changes,
  Command,
  CommandOptions,
  EventKind,
  EventOf,
  FollowOptions,
  MachineAccess,
  PurgatoryProject,
  RunOptions,
  RunResult,
  SandboxOptions,
  SandboxPlace,
} from "@ueberbrot/purgatory";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import type * as Sink from "effect/Sink";
import type * as Stream from "effect/Stream";

import { attempt } from "./error.ts";
import type { PurgatoryError } from "./error.ts";
import { inputOf, streamOf, textOf } from "./streams.ts";

/** Options for `Sandbox.make` and `Sandbox.layer`. */
export interface NewSandboxOptions extends SandboxOptions {
  /** Leaves the sandbox there at the end of the scope, so that someone can review it, for example with `purgatory diff`. */
  keep?: boolean;
}

/** A command that runs. */
export interface RunningCommand {
  /** Waits for its end. 125 when Purgatory could not start it, and 128 plus the number of the signal that ended it. */
  readonly exitCode: Effect.Effect<number>;
  /** Asks it to end. */
  readonly kill: (
    signal?: "SIGHUP" | "SIGINT" | "SIGTERM"
  ) => Effect.Effect<void>;
  /** You can run this once. */
  readonly stderr: Stream.Stream<string, PurgatoryError>;
  /** What the command reads. Its input ends with the stream that you run into this. */
  readonly stdin: Sink.Sink<void, string | Uint8Array>;
  /** You can run this once. A command waits when nobody reads what it writes. */
  readonly stdout: Stream.Stream<string, PurgatoryError>;
}

interface Opened extends SandboxPlace {
  /**
   * Copies the changes that you read into the project, and deletes the sandbox. It fails with `review_outdated` when a command
   * changed something since then. With `paths`, the sandbox stays with the other changes.
   */
  readonly accept: (
    read: Pick<Changes, "digest">,
    options?: AcceptOptions
  ) => Effect.Effect<void, PurgatoryError>;
  /** Reads what the commands changed. */
  readonly changes: Effect.Effect<Changes, PurgatoryError>;
  /** Ends the commands and the virtual machine, and deletes the sandbox with its changes. */
  readonly discard: Effect.Effect<void, PurgatoryError>;
  /** What happened in the sandbox since its beginning, and what happens until it is gone. It needs the log. */
  readonly events: <Kind extends EventKind = EventKind>(
    options?: Omit<FollowOptions<Kind>, "signal">
  ) => Stream.Stream<EventOf<Kind>, PurgatoryError>;
  /** Whether the commands run in a virtual machine. */
  readonly isMachine: boolean;
  /** Runs a command and collects what it writes. A command that fails is no error. An interruption ends the command. */
  readonly run: (
    command: Command,
    options?: Omit<RunOptions, "signal">
  ) => Effect.Effect<RunResult, PurgatoryError>;
  /** Starts a command, for example a server or an agent. It ends with the scope. */
  readonly spawn: (
    command: Command,
    options?: Omit<CommandOptions, "signal">
  ) => Effect.Effect<RunningCommand, PurgatoryError, Scope.Scope>;
  /**
   * Lets the virtual machine of a sandbox with `vm` stay on until `stopMachine`, or until the scope of the sandbox ends. Then up to
   * 32 commands can run at once. `accept` fails with `still_running` while the machine is on.
   */
  readonly startMachine: (
    more?: MachineAccess
  ) => Effect.Effect<void, PurgatoryError>;
  /** Turns off the virtual machine with everything that runs in it. Read the changes again before `accept`. */
  readonly stopMachine: Effect.Effect<void, PurgatoryError>;
}

/** Finds all sandboxes, those of other projects too. */
export const listSandboxes = Effect.fn("listSandboxes")(
  (options?: PurgatoryProject) => attempt(async () => await list(options))
);

/** What happens in all sandboxes from now on. It needs the log. */
export const followEvents = <Kind extends EventKind = EventKind>(
  options?: PurgatoryProject,
  wish?: Omit<FollowOptions<Kind>, "signal">
) => streamOf((signal) => follow<Kind>(options, { ...wish, signal }));

// WARNING: Someone else can use the sandbox at the end of the scope, and the program did nothing wrong then.
const orWarn = (work: Effect.Effect<void, PurgatoryError>) =>
  work.pipe(
    Effect.catchTag("PurgatoryError", ({ message }) =>
      Effect.logWarning(message)
    )
  );

const machineOf = Effect.fnUntraced(function* machineOf(
  options: PurgatoryProject,
  base: Base
) {
  let isOurs = false;

  const stop = attempt(async () => {
    await base.stopMachine();
    isOurs = false;
  });

  // WARNING: A machine that was on before belongs to someone else.
  const start = (more?: MachineAccess) =>
    attempt(async () => {
      const all = isOurs ? [] : await list(options);
      const own = all.find(({ id }) => id === base.id);
      await base.startMachine(more);
      isOurs ||= own?.machine === "off";
    });

  yield* Effect.addFinalizer(() =>
    Effect.suspend(() => (isOurs ? stop : Effect.void)).pipe(
      Effect.catchReason(
        "PurgatoryError",
        "unknown_sandbox",
        () => Effect.void
      ),
      orWarn
    )
  );

  return { start, stop };
});

const serve = Effect.fnUntraced(function* serve(
  options: SandboxOptions,
  base: Base,
  isMachine: boolean
) {
  const { id, path, project } = base;
  const machine = yield* machineOf(options, base);

  const spawn: Opened["spawn"] = Effect.fn("Sandbox.spawn")(
    function* spawn(command, only) {
      const child = yield* Effect.acquireRelease(
        attempt(async () => await base.spawn(command, only)),
        ({ exitCode, kill }) =>
          Effect.promise(async () => {
            kill();
            await exitCode;
          })
      );

      return {
        exitCode: Effect.promise(async () => await child.exitCode),
        kill: (signal) =>
          Effect.sync(() => {
            child.kill(signal);
          }),
        stderr: textOf(child.stderr),
        stdin: inputOf(child.stdin),
        stdout: textOf(child.stdout),
      };
    }
  );

  const opened: Opened = {
    id,
    isMachine,
    path,
    project,
    spawn,
    accept: Effect.fn("Sandbox.accept")((read, how) =>
      attempt(async () => {
        await base.accept(read, how);
      })
    ),
    changes: attempt(async () => await base.changes()).pipe(
      Effect.withSpan("Sandbox.changes")
    ),
    discard: attempt(async () => {
      await base.discard();
    }).pipe(Effect.withSpan("Sandbox.discard")),
    events: (wish) => streamOf((signal) => base.events({ ...wish, signal })),
    run: Effect.fn("Sandbox.run")((command, only) =>
      attempt(async (signal) => await base.run(command, { ...only, signal }))
    ),
    startMachine: Effect.fn("Sandbox.startMachine")(machine.start),
    stopMachine: machine.stop.pipe(Effect.withSpan("Sandbox.stopMachine")),
  };

  return opened;
});

/** A copy of the project in which commands run. */
export class Sandbox extends Context.Service<Sandbox, Opened>()(
  "@ueberbrot/purgatory-effect/sandbox"
) {
  /**
   * Copies the project into a new sandbox, which is discarded at the end of the scope, unless you accepted it or set `keep`. If
   * someone else still uses it then, it stays, and the log of your program has a warning.
   */
  static readonly make = Effect.fn("Sandbox.make")(function* make({
    keep = false,
    ...options
  }: NewSandboxOptions = {}) {
    const base = yield* Effect.acquireRelease(
      attempt(async () => await createSandbox(options)),
      (sandbox) =>
        keep
          ? Effect.void
          : orWarn(
              attempt(async () => {
                await sandbox.discard();
              })
            )
    );

    return yield* serve(options, base, options.vm === true);
  });

  /** Goes on in a sandbox that is there, by its id or the beginning of it. It stays at the end of the scope. */
  static readonly open = Effect.fn("Sandbox.open")(function* open(
    id: string,
    options: SandboxOptions = {}
  ) {
    const base = yield* attempt(async () => await openSandbox(id, options));
    const all = yield* listSandboxes(options);
    const own = all.find((sandbox) => sandbox.id === base.id);

    return yield* serve(options, base, own?.machine !== undefined);
  });

  /** A new sandbox for everything that needs one, as from `make`. */
  static readonly layer = (options?: NewSandboxOptions) =>
    Layer.effect(Sandbox, Sandbox.make(options));

  /** A sandbox that is there, as from `open`. */
  static readonly layerOpen = (id: string, options?: SandboxOptions) =>
    Layer.effect(Sandbox, Sandbox.open(id, options));
}
