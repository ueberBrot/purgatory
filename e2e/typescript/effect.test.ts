import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { Effect, Fiber, Layer, Stream } from "effect";
import { LanguageModel } from "effect/ai";
import { expect, expectTypeOf } from "vite-plus/test";

import {
  SandboxToolkit,
  SandboxToolkitLayer,
} from "../../packages/purgatory-effect/src/ai.ts";
import {
  followEvents,
  listSandboxes,
  planMachines,
  Sandbox,
  setUpMachines,
} from "../../packages/purgatory-effect/src/index.ts";
import type {
  PurgatoryError,
  RunResult,
} from "../../packages/purgatory-effect/src/index.ts";
import { PURGATORY } from "../build-purgatory.ts";
import { cloneParts, hasMachines } from "../machine/parts.ts";
import { test } from "../world.ts";

const canHaveMachines =
  process.platform === "darwin" && process.arch === "arm64";

test("an effect accepts what a command changed, and leaves no sandbox", async ({
  world: { notes, project },
}) => {
  const options = { project, purgatory: PURGATORY };

  const program = Effect.gen(function* program() {
    const sandbox = yield* Sandbox;
    const run = sandbox.run("echo changed > notes.txt; echo oops >&2; exit 3");

    expectTypeOf(run).toEqualTypeOf<Effect.Effect<RunResult, PurgatoryError>>();

    const ran = yield* run;
    const early = yield* sandbox.changes;
    yield* sandbox.run("echo more > more.txt");

    const refused = yield* sandbox.accept(early).pipe(
      Effect.as("accepted"),
      Effect.catchReason("PurgatoryError", "review_outdated", (reason) =>
        Effect.succeed(`${reason._tag} ${reason.fix ?? ""}`)
      )
    );

    yield* sandbox.accept(yield* sandbox.changes, { paths: ["notes.txt"] });

    return { ran, refused };
  });

  const { ran, refused } = await Effect.runPromise(
    program.pipe(Effect.provide(Sandbox.layer(options)))
  );

  expect(ran).toStrictEqual({ exitCode: 3, stderr: "oops\n", stdout: "" });
  expect(refused).toMatch(/^review_outdated .+/u);
  await expect(readFile(notes, "utf-8")).resolves.toBe("changed\n");
  await expect(
    Effect.runPromise(listSandboxes(options))
  ).resolves.toStrictEqual([]);
});

test("a sandbox can stay after its scope, and another one goes on in it", async ({
  world: { project },
}) => {
  const options = { project, purgatory: PURGATORY };

  const first = Effect.gen(function* first() {
    const { id, run } = yield* Sandbox.make({ ...options, keep: true });
    yield* run("echo one > one");

    return id;
  });

  const id = await Effect.runPromise(Effect.scoped(first));

  const second = Effect.gen(function* second() {
    const { changes, discard, isMachine, run } = yield* Sandbox;

    expect(isMachine).toBeFalsy();

    const { stdout } = yield* run("cat one");
    const read = yield* changes;
    yield* discard;

    return { paths: read.changes.map((change) => change.path), stdout };
  });

  await expect(
    Effect.runPromise(
      second.pipe(Effect.provide(Sandbox.layerOpen(id, options)))
    )
  ).resolves.toStrictEqual({ paths: ["one"], stdout: "one\n" });

  const gone = await Effect.runPromise(
    Effect.flip(Effect.scoped(Sandbox.open(id, options)))
  );

  expect(gone.reason._tag).toBe("unknown_sandbox");
  expect(gone.message).toContain(id);
});

test("a program that is missing is an error with its cause", async ({
  world: { project },
}) => {
  const options = { project, purgatory: "/no/such/purgatory" };
  const failed = await Effect.runPromise(Effect.flip(listSandboxes(options)));

  expect(failed.reason._tag).toBe("system_failed");
  expect(failed.message).toContain("ENOENT");
  expect(failed.cause).toBeInstanceOf(Error);
});

test("an interruption ends the command before the next one begins", async ({
  world: { project },
}) => {
  const program = Effect.gen(function* program() {
    const { accept, changes, run } = yield* Sandbox;

    const inTime = yield* run("trap '' TERM; echo made > made; sleep 60").pipe(
      Effect.timeoutOption("1 second")
    );

    expect(inTime._tag).toBe("None");

    yield* accept(yield* changes);
  });

  await Effect.runPromise(
    program.pipe(
      Effect.provide(Sandbox.layer({ project, purgatory: PURGATORY }))
    )
  );

  await expect(readFile(path.join(project, "made"), "utf-8")).resolves.toBe(
    "made\n"
  );
});

test("an effect talks to a command, which ends with its scope", async ({
  world: { project },
}) => {
  const program = Effect.gen(function* program() {
    const { changes, spawn } = yield* Sandbox;

    const cat = yield* spawn("cat; echo oops >&2; exit 4");
    yield* Stream.run(Stream.make("ü ", Buffer.from("hello")), cat.stdin);

    const said = yield* Effect.all([
      Stream.mkString(cat.stdout),
      Stream.mkString(cat.stderr),
      cat.exitCode,
    ]);

    const sleeper = yield* spawn(["sleep", "60"]);
    yield* sleeper.kill();
    const killed = yield* sleeper.exitCode;

    const silent = yield* Effect.scoped(
      Effect.gen(function* silent() {
        const { stdout } = yield* spawn("echo up; sleep 60");

        return yield* stdout.pipe(
          Stream.runDrain,
          Effect.timeoutOption("1 second")
        );
      })
    );

    yield* changes;

    return { killed, said, silent: silent._tag };
  });

  await expect(
    Effect.runPromise(
      program.pipe(
        Effect.scoped,
        Effect.provide(Sandbox.layer({ project, purgatory: PURGATORY }))
      )
    )
  ).resolves.toStrictEqual({
    killed: 143,
    said: ["ü hello", "oops\n", 4],
    silent: "None",
  });
});

test("streams tell what happens until nobody listens", async ({
  world: { project },
}) => {
  const options = { project, purgatory: PURGATORY };

  const program = Effect.gen(function* program() {
    const { events, run } = yield* Sandbox;

    const all = yield* followEvents(options, { only: ["ended"] }).pipe(
      Stream.runDrain,
      Effect.forkChild
    );

    yield* run("exit 7");

    const statuses = yield* events({ only: ["ended"] }).pipe(
      Stream.map(({ status }) => status),
      Stream.take(1),
      Stream.runCollect
    );

    yield* Fiber.interrupt(all);

    return statuses;
  });

  await expect(
    Effect.runPromise(program.pipe(Effect.provide(Sandbox.layer(options))))
  ).resolves.toStrictEqual([7]);
});

test.skipIf(!canHaveMachines)(
  "an effect reads what machines need, and gets only what the user agreed to",
  async ({ world: { project } }) => {
    const options = { project, purgatory: PURGATORY };

    const program = Effect.gen(function* program() {
      const missing = yield* Effect.flip(
        Effect.scoped(Sandbox.make({ ...options, vm: true }))
      );

      const plan = yield* planMachines(options);

      const other = yield* Effect.flip(
        Stream.runDrain(
          setUpMachines({ ...plan, digest: "0123456789abcdef" }, options)
        )
      );

      return [missing.reason._tag, plan.isReady, other.reason._tag];
    });

    await expect(Effect.runPromise(program)).resolves.toStrictEqual([
      "vm_not_ready",
      false,
      "not_agreed",
    ]);
  }
);

const callsOf = (calls: { name: string; params: object }[]) =>
  Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: () =>
        Effect.succeed(
          calls.map(({ name, params }, index) => ({
            name,
            params,
            id: `call-${index}`,
            type: "tool-call" as const,
          }))
        ),
      streamText: () => Stream.empty,
    })
  );

const answersTo = Effect.fnUntraced(function* answersTo(
  calls: Parameters<typeof callsOf>[0]
) {
  const { toolResults } = yield* LanguageModel.generateText({
    prompt: "Do it.",
    toolkit: SandboxToolkit,
  }).pipe(Effect.provide(callsOf(calls)));

  const all = toolResults.map(
    ({ id, result }) => [Number(id.slice(5)), result] as const
  );

  return all.toSorted(([a], [b]) => a - b).map(([, result]) => result);
});

test("a model works on files and runs commands, only in the sandbox", async ({
  world: { notes, project },
}) => {
  await mkdir(path.join(project, "src"));
  await writeFile(path.join(project, "src/app.ts"), "one\ntwo\ntwo\nthree");
  await writeFile(path.join(project, "data"), Buffer.from([0xff, 0xfe, 0]));
  await symlink("/etc/hosts", path.join(project, "hosts"));

  const program = Effect.gen(function* program() {
    const read = yield* answersTo([
      { name: "readFile", params: { path: "src/app.ts" } },
      {
        name: "readFile",
        params: {
          fromLine: 2,
          lines: 1,
          path: notes.replace("notes.txt", "src/app.ts"),
        },
      },
      { name: "readFile", params: { fromLine: 9, path: "src/app.ts" } },
      { name: "readFile", params: { path: "hosts" } },
      { name: "readFile", params: { path: "../secret" } },
      { name: "readFile", params: { path: "src" } },
      { name: "readFile", params: { path: "data" } },
      { name: "readFile", params: { path: "none" } },
    ]);

    const changed = yield* answersTo([
      {
        name: "editFile",
        params: { newText: "1", oldText: "one", path: "src/app.ts" },
      },
      {
        name: "editFile",
        params: { newText: "$&3", oldText: "three", path: "src/app.ts" },
      },
      {
        name: "editFile",
        params: { newText: "2", oldText: "two", path: "src/app.ts" },
      },
      {
        name: "editFile",
        params: { newText: "2", oldText: "four", path: "src/app.ts" },
      },
      { name: "writeFile", params: { content: "ü\n", path: "new/a b.txt" } },
      { name: "writeFile", params: { content: "", path: "src" } },
    ]);

    const ran = yield* answersTo([
      {
        name: "runCommand",
        params: { command: "cat app.ts '../new/a b.txt'; exit 2", cwd: "src" },
      },
      {
        name: "runCommand",
        params: { command: "echo begun; sleep 60", timeoutSeconds: 1 },
      },
      {
        name: "runCommand",
        params: { command: "yes | head -c 100000; echo end" },
      },
    ]);

    return { changed, ran, read };
  });

  const { changed, ran, read } = await Effect.runPromise(
    program.pipe(
      Effect.provide(
        SandboxToolkitLayer.pipe(
          Layer.provide(Sandbox.layer({ project, purgatory: PURGATORY }))
        )
      )
    )
  );

  expect(read).toStrictEqual([
    "one\ntwo\ntwo\nthree",
    "two\n[Lines 2 to 2 of 4. To read on, set fromLine to 3.]",
    "[The file has only 4 lines.]",
    "hosts is a link that leads out of the project.",
    "../secret is no file in the project. Give its path from the top of the project, such as src/index.ts.",
    "src is a folder, not a file.",
    "data is not text in UTF-8.",
    "none does not exist in the sandbox.",
  ]);
  expect(changed).toStrictEqual([
    "Edited src/app.ts in the sandbox.",
    "Edited src/app.ts in the sandbox.",
    expect.stringContaining("more than once"),
    expect.stringContaining("oldText is not in src/app.ts"),
    "Wrote new/a b.txt in the sandbox.",
    "src could not be written. It is a folder.",
  ]);

  const [plain, late, long] = ran;

  expect([plain, late]).toStrictEqual([
    { exitCode: 2, output: "1\ntwo\ntwo\n$&3ü\n" },
    {
      exitCode: 143,
      output:
        "begun\n\n[Stopped after 1 s. For more time, set timeoutSeconds.]",
    },
  ]);
  expect(JSON.stringify(long)).toMatch(
    /"\[The first 60004 characters are left out\.\]\\n[y\\n]+end\\n"/u
  );
  await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");
});

test.skipIf(!hasMachines)(
  "a model calls several tools at once in a machine",
  async ({ world: { logs, project } }) => {
    await cloneParts(path.dirname(logs));
    const options = { project, purgatory: PURGATORY };

    const program = Effect.gen(function* program() {
      const { accept, changes, stopMachine } = yield* Sandbox;
      const wait = "echo up > $0; until [ -e $1 ]; do sleep 0.1; done; uname";

      const answers = yield* answersTo([
        {
          name: "runCommand",
          params: { command: `sh -c '${wait}' one two` },
        },
        {
          name: "runCommand",
          params: { command: `sh -c '${wait}' two one` },
        },
        { name: "readFile", params: { path: "notes.txt" } },
      ]);

      const early = yield* Effect.flip(accept(yield* changes));
      yield* stopMachine;
      yield* accept(yield* changes);

      return { answers, early: early.reason._tag };
    });

    const linux = { exitCode: 0, output: "Linux\n" };

    await expect(
      Effect.runPromise(
        program.pipe(
          Effect.provide(
            SandboxToolkitLayer.pipe(
              Layer.provideMerge(Sandbox.layer({ ...options, vm: true }))
            )
          )
        )
      )
    ).resolves.toStrictEqual({
      answers: [linux, linux, "original\n"],
      early: "still_running",
    });
    await expect(
      Effect.runPromise(listSandboxes(options))
    ).resolves.toStrictEqual([]);
  }
);

test.skipIf(!hasMachines)(
  "a machine that was on before stays on after the scope",
  async ({ world: { logs, project } }) => {
    await cloneParts(path.dirname(logs));
    const options = { project, purgatory: PURGATORY };

    const start = Effect.gen(function* start() {
      const { startMachine } = yield* Sandbox;
      yield* startMachine();
    });

    const program = Effect.gen(function* program() {
      const { id, startMachine } = yield* Sandbox.make({
        ...options,
        vm: true,
      });

      const goOn = start.pipe(Effect.provide(Sandbox.layerOpen(id, options)));

      const power = listSandboxes(options).pipe(
        Effect.map((all) => all.map(({ machine }) => machine))
      );

      yield* goOn;
      const own = yield* power;
      yield* startMachine();
      yield* goOn;

      return [own, yield* power];
    });

    await expect(
      Effect.runPromise(Effect.scoped(program))
    ).resolves.toStrictEqual([["off"], ["on"]]);
    await expect(
      Effect.runPromise(listSandboxes(options))
    ).resolves.toStrictEqual([]);
  }
);
