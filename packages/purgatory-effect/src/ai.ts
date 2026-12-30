import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import { edit, read, write } from "./files.ts";
import { Sandbox } from "./sandbox.ts";

const LONGEST_OUTPUT = 40_000;
const DEFAULT_SECONDS = 240;

// WARNING: A machine takes up to 32 commands at once and refuses more.
const MOST_COMMANDS = 20;
const MOST_FILE_WORK = 8;

const Problem = Schema.String;

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));

const File = Schema.String.annotate({
  description: "The file, from the top of the project, such as `src/index.ts`.",
});

/** Lets a model run a shell command in the sandbox. */
export const RunCommand = Tool.make("runCommand", {
  description:
    "Runs a shell command in a sandboxed copy of the project and answers its output, errors included, and its exit status. Files stay between calls, but each command gets a new shell. A command can write only inside the sandbox, and reach only the hosts that the user allowed. When one was blocked, the output says so.",
  failure: Problem,
  failureMode: "return",
  parameters: Schema.Struct({
    command: Schema.String.annotate({
      description:
        "A command for /bin/sh, such as `npm ci && npm test 2>&1 | tail -20`.",
    }),
    cwd: Schema.optionalKey(
      Schema.String.annotate({
        description:
          "The folder to start in, relative to the top of the project, such as `packages/api`.",
      })
    ),
    timeoutSeconds: Schema.optionalKey(
      Schema.Int.check(
        Schema.isBetween({ maximum: 86_400, minimum: 1 })
      ).annotate({
        description: `When to stop the command. By default after ${DEFAULT_SECONDS} seconds.`,
      })
    ),
  }),
  success: Schema.Struct({ exitCode: Schema.Int, output: Schema.String }),
}).annotate(Tool.Destructive, false);

/** Lets a model read a text file in the sandbox. */
export const ReadFile = Tool.make("readFile", {
  description:
    "Answers the text of a file in the sandbox, as it is now. When it is too long for one answer, the end says how to read on.",
  failure: Problem,
  failureMode: "return",
  parameters: Schema.Struct({
    fromLine: Schema.optionalKey(
      Count.annotate({ description: "The first line to answer." })
    ),
    lines: Schema.optionalKey(
      Count.annotate({
        description:
          "How many lines to answer. Leave it out for as many as fit.",
      })
    ),
    path: File,
  }),
  success: Schema.String,
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

/** Lets a model write a whole text file in the sandbox. */
export const WriteFile = Tool.make("writeFile", {
  description:
    "Writes a whole text file in the sandbox, new or in place of the old one, and makes the folders that it needs. The user's own files stay as they are.",
  failure: Problem,
  failureMode: "return",
  parameters: Schema.Struct({
    content: Schema.String.annotate({
      description: "Everything that the file has to contain.",
    }),
    path: File,
  }),
  success: Schema.String,
})
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

/** Lets a model replace one piece of a text file in the sandbox. */
export const EditFile = Tool.make("editFile", {
  description:
    "Replaces one piece of a text file in the sandbox. It changes nothing unless oldText is in the file exactly once.",
  failure: Problem,
  failureMode: "return",
  parameters: Schema.Struct({
    newText: Schema.String.annotate({
      description: "What comes in its place. Empty to delete it.",
    }),
    oldText: Schema.String.annotate({
      description:
        "What to replace, exactly as it is in the file, with enough around it that only one place matches.",
    }),
    path: File,
  }),
  success: Schema.String,
})
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false);

/** What a coding agent needs in a sandbox. `SandboxToolkitLayer` does the work. */
export const SandboxToolkit = Toolkit.make(
  RunCommand,
  ReadFile,
  WriteFile,
  EditFile
);

const run = Effect.fnUntraced(
  function* run(
    sandbox: Sandbox["Service"],
    {
      command,
      cwd = ".",
      timeoutSeconds = DEFAULT_SECONDS,
    }: Tool.Parameters<typeof RunCommand>
  ) {
    const child = yield* sandbox.spawn(command, { cwd });
    yield* Stream.run(Stream.empty, child.stdin);
    let output = "";
    let leftOut = 0;

    const shorten = (longest: number) => {
      if (output.length > longest) {
        leftOut += output.length - LONGEST_OUTPUT;
        output = output.slice(-LONGEST_OUTPUT).toWellFormed();
      }
    };

    const reading = yield* Stream.merge(child.stdout, child.stderr).pipe(
      Stream.runForEach((part) =>
        Effect.sync(() => {
          output += part;
          shorten(2 * LONGEST_OUTPUT);
        })
      ),
      Effect.forkScoped
    );

    const inTime = yield* child.exitCode.pipe(
      Effect.timeoutOption(Duration.seconds(timeoutSeconds))
    );

    if (Option.isNone(inTime)) {
      yield* child.kill();
    }

    const exitCode = yield* child.exitCode;
    // WARNING: What a command leaves in the background can keep its output open.
    yield* Fiber.join(reading).pipe(Effect.timeoutOption("2 seconds"));
    shorten(LONGEST_OUTPUT);

    const parts = [
      ...(leftOut > 0
        ? [`[The first ${leftOut} characters are left out.]\n`]
        : []),
      output,
      ...(Option.isNone(inTime)
        ? [
            `\n[Stopped after ${timeoutSeconds} s. For more time, set timeoutSeconds.]`,
          ]
        : []),
    ];

    return { exitCode, output: parts.join("") };
  },
  Effect.scoped,
  Effect.mapError(({ message }) => message)
);

/**
 * Does the work of `SandboxToolkit` in the sandbox of the layer. In a sandbox with `vm`, the first tool turns on its machine, which
 * stays on until `stopMachine` or the end of the sandbox.
 */
export const SandboxToolkitLayer = SandboxToolkit.toLayer(
  Effect.gen(function* handlers() {
    const sandbox = yield* Sandbox;
    const commands = yield* Semaphore.make(MOST_COMMANDS);
    const files = yield* Semaphore.make(MOST_FILE_WORK);
    // WARNING: Models call several tools at once, and a second edit has to see the first one.
    const alone = Semaphore.withPermits(files, MOST_FILE_WORK);
    const beside = Semaphore.withPermit(files);

    const ready = sandbox.isMachine
      ? sandbox.startMachine().pipe(Effect.mapError(({ message }) => message))
      : Effect.void;

    return SandboxToolkit.of({
      editFile: (wish) =>
        ready.pipe(Effect.andThen(edit(sandbox, wish)), alone),
      readFile: (wish) =>
        ready.pipe(Effect.andThen(read(sandbox, wish)), beside),
      runCommand: (wish) =>
        ready.pipe(
          Effect.andThen(run(sandbox, wish)),
          Semaphore.withPermit(commands)
        ),
      writeFile: (wish) =>
        ready.pipe(Effect.andThen(write(sandbox, wish)), alone),
    });
  })
);
