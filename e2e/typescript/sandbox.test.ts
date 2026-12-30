import {
  appendFile,
  readdir,
  readFile,
  symlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { text } from "node:stream/consumers";
import { setImmediate } from "node:timers/promises";

import { expect, expectTypeOf, vi } from "vite-plus/test";

import {
  createSandbox,
  followEvents,
  listSandboxes,
  openSandbox,
  sandboxOptions,
} from "../../packages/purgatory/src/index.ts";
import type {
  AcceptOptions,
  Allowed,
  EventOf,
  Key,
  PurgatoryEvent,
  RunResult,
  SandboxOptions,
} from "../../packages/purgatory/src/index.ts";
import { purgatorySandbox } from "../../packages/purgatory/src/tanstack-ai.ts";
import { PURGATORY } from "../build-purgatory.ts";
import { test } from "../world.ts";

test("an app runs commands in a copy, and the project stays as it is", async ({
  world: { env, purgatory, notes, project },
}) => {
  vi.stubEnv("SECRET", "of the app");

  const sandbox = await createSandbox({
    env: { ALWAYS: "1", LEFT: "out" },
    purgatory: PURGATORY,
    project,
  });

  expect(sandbox.project).toBe(project);
  expect(sandbox.path).toContain(path.join(env.HOME ?? "", ".purgatory"));

  const line = await sandbox.run(
    'mkdir src; echo changed > notes.txt; echo "$ALWAYS$SECRET"; echo oops >&2; exit 3'
  );

  expect(line).toStrictEqual({ exitCode: 3, stderr: "oops\n", stdout: "1\n" });

  const words = await sandbox.run(["printf", "%s|", "a b", "$ALWAYS", ""]);

  expect(words.stdout).toBe("a b|$ALWAYS||");

  const only = await sandbox.run(
    'cat; basename "$PWD"; echo "$ALWAYS$ONCE$LEFT"',
    { cwd: "src", env: { LEFT: env.NOTHING, ONCE: "2" }, input: "ü said\n" }
  );

  expect(only.stdout).toBe("ü said\nsrc\n12\n");

  await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");

  await expect(listSandboxes({ purgatory: PURGATORY })).resolves.toStrictEqual([
    { id: sandbox.id, path: sandbox.path, project },
  ]);

  await sandbox.discard();
  await sandbox.discard();

  const list = await purgatory("list");

  expect(list.stdout).toBe("");
  await expect(sandbox.run("true")).rejects.toThrow(
    `the sandbox ${sandbox.id} is gone`
  );
});

test("a command gets a placeholder instead of a key", async ({
  world: { project, purgatory },
}) => {
  vi.stubEnv("OPENAI_API_KEY", "sk-proj-of-the-app");

  const sandbox = await createSandbox({
    keys: [
      {
        header: "X-Team-Key",
        hosts: ["a.example", "b.example"],
        name: "MY_KEY",
        value: "secret",
      },
      "OPENAI_API_KEY",
    ],
    purgatory: PURGATORY,
    project,
  });

  const { stdout } = await sandbox.run("env");

  expect(stdout).toMatch(/^MY_KEY=purgatory[0-9a-f]{32}$/mu);
  expect(stdout).toMatch(/^OPENAI_API_KEY=sk-proj-purgatory[0-9a-f]{32}$/mu);
  expect(stdout).not.toMatch(/secret|of-the-app/u);

  const missing = sandbox.run("true", {
    keys: [{ hosts: ["a.b"], name: "OTHER" }],
  });

  await expect(missing).resolves.toMatchObject({ exitCode: 125 });

  const log = await purgatory("logs", sandbox.id, "--json");

  expect(log.stdout).toContain('"env":["MY_KEY","OPENAI_API_KEY"]');
  expect(log.stdout).not.toMatch(/secret|of-the-app/u);
});

test("an app talks to a command while it runs", async ({
  world: { project },
}) => {
  const sandbox = await createSandbox({ purgatory: PURGATORY, project });
  const cat = await sandbox.spawn("cat; echo oops >&2; exit 4");
  cat.stdin.write("ü hello\n");

  const { value } = await cat.stdout[Symbol.asyncIterator]().next();

  expect(value).toBe("ü hello\n");

  cat.stdin.end();

  await expect(cat.exitCode).resolves.toBe(4);
  await expect(text(cat.stderr)).resolves.toBe("oops\n");

  const sleeper = await sandbox.spawn(["sleep", "60"]);
  sleeper.kill();

  await expect(sleeper.exitCode).resolves.toBe(143);
  await expect(
    sandbox.run("sleep 60", { signal: AbortSignal.timeout(300) })
  ).rejects.toThrow("aborted");
  await expect(sandbox.changes()).resolves.toMatchObject({ changes: [] });

  const stubborn = sandbox.run("trap '' TERM; echo made > made; sleep 60", {
    signal: AbortSignal.timeout(1000),
  });

  await expect(stubborn).rejects.toThrow("aborted");

  await sandbox.accept(await sandbox.changes(), { paths: ["made"] });

  const last = await sandbox.spawn("sleep 60");
  await sandbox.discard();

  await expect(last.exitCode).resolves.toBe(143);
});

test("a sandbox ends with its block, unless the app keeps it", async ({
  world: { purgatory, project },
}) => {
  const options = { purgatory: PURGATORY, project };

  {
    await using sandbox = await createSandbox(options);
    await sandbox.run("echo new > new");
    await sandbox.accept(await sandbox.changes());
  }

  await expect(readdir(project)).resolves.toContain("new");

  {
    await using sandbox = await createSandbox(options);
    await sandbox.run("echo lost > lost");
  }

  await expect(readdir(project)).resolves.not.toContain("lost");

  const list = await purgatory("list");

  expect(list.stdout).toBe("");
});

test("an error tells the app how to fix it", async ({ world: { project } }) => {
  const options = { purgatory: PURGATORY, project };
  const sandbox = await createSandbox(options);
  const { digest } = await sandbox.changes();
  await sandbox.run("echo late > notes.txt");

  await expect(sandbox.accept({ digest })).rejects.toThrow(
    expect.objectContaining({
      code: "review_outdated",
      fix: "Read the changes again, not only their list, then accept them.",
      name: "PurgatoryError",
    })
  );
  await expect(openSandbox("abc", options)).rejects.toThrow(
    expect.objectContaining({
      code: "unknown_sandbox",
      message: "purgatory: there is no sandbox abc",
    })
  );
});

const blocked = () => followEvents({}, { only: ["blocked"] });

test("the types tell what goes together", () => {
  expectTypeOf<{ branch: string }>().toExtend<AcceptOptions>();
  expectTypeOf<{ merge: true; paths: ["a"] }>().toExtend<AcceptOptions>();
  expectTypeOf<{
    branch: string;
    paths: ["a"];
  }>().not.toExtend<AcceptOptions>();

  expectTypeOf<["claude", "*.example.com", "localhost:3000"]>().toExtend<
    Allowed[]
  >();
  expectTypeOf<"cluade">().not.toExtend<Allowed>();

  expectTypeOf<"OPENAI_API_KEY">().toExtend<Key>();
  expectTypeOf<{ name: "GH_TOKEN"; value: string }>().toExtend<Key>();
  expectTypeOf<{ hosts: ["a.example"]; name: "MY_KEY" }>().toExtend<Key>();
  expectTypeOf<"MY_KEY">().not.toExtend<Key>();
  expectTypeOf<{ name: "MY_KEY" }>().not.toExtend<Key>();

  const shared = sandboxOptions({ allow: ["npm"], keys: ["GH_TOKEN"] });

  expectTypeOf(shared).toEqualTypeOf<{
    readonly allow: readonly ["npm"];
    readonly keys: readonly ["GH_TOKEN"];
  }>();
  expectTypeOf(shared).toExtend<SandboxOptions>();

  expectTypeOf(blocked).returns.toExtend<AsyncIterable<EventOf<"blocked">>>();
  expectTypeOf<EventOf<"blocked">["host"]>().toEqualTypeOf<string>();
  expectTypeOf<RunResult["exitCode"]>().toEqualTypeOf<number>();
});

test("an app shows the changes, and accepts some before the others", async ({
  world: { purgatory, notes, project },
}) => {
  const sandbox = await createSandbox({ purgatory: PURGATORY, project });
  const odd = 'a "b" ü';

  await sandbox.run([
    "sh",
    "-c",
    'echo > "$1"; echo > --merge; echo > abc; echo changed > notes.txt; head -c 9 /dev/zero > image; mkdir folder',
    "sh",
    odd,
  ]);

  const { changes, digest, ...others } = await sandbox.changes();

  expect(others).toStrictEqual({
    commits: [],
    historyUnknown: false,
    leftovers: false,
    leftOut: [],
    needsMerge: [],
    refused: [],
    sandbox: sandbox.id,
  });
  expect(changes.map((change) => change.path)).toStrictEqual([
    "--merge",
    odd,
    "abc",
    "folder",
    "image",
    "notes.txt",
  ]);
  expect(changes.slice(3)).toStrictEqual([
    {
      change: "added",
      kind: "folder",
      note: "folder",
      notShown: false,
      path: "folder",
    },
    { change: "added", kind: "file", notShown: true, path: "image" },
    {
      change: "changed",
      kind: "file",
      notShown: false,
      patch:
        "diff --git a/notes.txt b/notes.txt\n--- a/notes.txt\n+++ b/notes.txt\n@@ -1 +1 @@\n-original\n+changed\n",
      path: "notes.txt",
    },
  ]);

  await expect(sandbox.accept({ digest }, { paths: [] })).rejects.toThrow(
    "paths names nothing. Leave it out to accept everything."
  );
  await expect(readdir(project)).resolves.toStrictEqual(["notes.txt"]);
  await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");

  await purgatory("exec", sandbox.id, "sh", "-c", "echo late > abc");

  await expect(sandbox.accept({ digest })).rejects.toThrow(
    "changed after you read the changes"
  );

  await sandbox.accept(await sandbox.changes(), { paths: [odd] });

  const arrived = await readdir(project);

  expect(new Set(arrived)).toStrictEqual(new Set([odd, "notes.txt"]));

  await sandbox.accept(await sandbox.changes(), { paths: ["--merge", "abc"] });
  const left = await sandbox.changes();

  expect(left.changes.map((change) => change.path)).toStrictEqual([
    "folder",
    "image",
    "notes.txt",
  ]);

  await sandbox.accept(left);

  await expect(readdir(project)).resolves.toHaveLength(6);
  await expect(readFile(notes, "utf-8")).resolves.toBe("changed\n");
  await expect(sandbox.changes()).rejects.toThrow(
    `There is no sandbox ${sandbox.id}`
  );
});

test("an app doesn't hold more than it can take", async ({
  world: { env, project },
}) => {
  const purgatory = path.join(env.HOME ?? "", "purgatory");
  const script = "#!/bin/sh\nexec head -c 140000000 /dev/zero\n";
  await writeFile(purgatory, script, { mode: 0o755 });

  await expect(listSandboxes({ purgatory, project })).rejects.toThrow(
    "longer than 128 MB"
  );
});

test("an app hears which changes need a merge", async ({
  world: { notes, project },
}) => {
  await writeFile(notes, "1\n2\n3\n4\n");
  const sandbox = await createSandbox({ purgatory: PURGATORY, project });
  await sandbox.run(["perl", "-pi", "-e", "s/^1$/theirs/", "notes.txt"]);
  await appendFile(notes, "mine\n");

  const changes = await sandbox.changes();

  expect(changes.needsMerge).toStrictEqual(["notes.txt"]);
  await expect(sandbox.accept(changes)).rejects.toThrow("notes.txt");

  await sandbox.accept(changes, { merge: true });

  await expect(readFile(notes, "utf-8")).resolves.toBe(
    "theirs\n2\n3\n4\nmine\n"
  );
});

test("an app brings the commits into a branch", async ({
  world: { git, purgatory, project },
}) => {
  await git("init", "-q", "-b", "main");
  await git("add", ".");
  await git("commit", "-qm", "one");
  const sandbox = await createSandbox({ purgatory: PURGATORY, project });
  await sandbox.run(
    "echo 2 > new; git add new; git -c user.name=b -c user.email=b@example.com commit -qm two"
  );

  const changes = await sandbox.changes();

  expect(changes.commits).toMatchObject([{ files: ["new"], subject: "two" }]);

  await sandbox.accept(changes, { branch: "feat/new" });

  await expect(git("log", "--format=%an %s", "feat/new")).resolves.toBe(
    "b two\na one\n"
  );
  await expect(readdir(project)).resolves.not.toContain("new");

  const log = await purgatory("logs", sandbox.id, "--json");

  expect(log.stdout).toContain('"branch":"feat/new"');
});

test("an app hears of a blocked host while the command still runs", async ({
  world: { project },
}) => {
  const sandbox = await createSandbox({
    logOutput: true,
    purgatory: PURGATORY,
    project,
  });

  const said = "a\u2028b ü";

  const running = sandbox.run([
    "sh",
    "-c",
    'curl -s https://blocked.example/; echo "$1"; for i in $(seq 500); do [ -e seen ] && exit 0; sleep 0.1; done; exit 1',
    "sh",
    said,
  ]);

  const events: PurgatoryEvent[] = [];

  for await (const event of sandbox.events()) {
    events.push(event);

    if (event.event === "blocked") {
      await writeFile(path.join(sandbox.path, "seen"), "");
    }

    if (event.event === "ended") {
      await sandbox.accept(await sandbox.changes(), { paths: ["seen"] });
      await sandbox.discard();
    }
  }

  await expect(running).resolves.toMatchObject({ exitCode: 0 });

  expect(events).toMatchObject([
    { project, event: "created", sandbox: sandbox.id },
    { command: ["sh", "-c", expect.any(String), "sh", said], event: "started" },
    { event: "blocked", host: "blocked.example", reason: "not_allowed" },
    { event: "output", stream: "stdout", text: `${said}\n` },
    {
      blocked: ["blocked.example"],
      event: "ended",
      refused: [{ host: "blocked.example", reason: "not_allowed" }],
      status: 0,
    },
    { changes: 1, event: "accepted", stays: true },
    { event: "discarded" },
  ]);
});

test("an app names a sandbox by its beginning, and Purgatory by a path in the project", async ({
  world: { purgatory, project },
}) => {
  await symlink(PURGATORY, path.join(project, "own-purgatory"));
  const options = { purgatory: "./own-purgatory", project };
  const { id } = await createSandbox(options);
  const opened = await openSandbox(id.slice(0, 5), options);

  expect(opened.id).toBe(id);

  const provider = purgatorySandbox(options);
  const resumed = await provider.resume({ id });

  await expect(resumed?.process.exec("echo hi")).resolves.toMatchObject({
    stdout: "hi\n",
  });

  await expect(openSandbox("", options)).rejects.toThrow("no sandbox");

  await provider.destroy({ id: "" });
  await provider.destroy({ id: "nothing" });

  const before = await purgatory("list");

  expect(before.stdout).toContain(id);

  await opened.discard();

  const after = await purgatory("list");

  expect(after.stdout).toBe("");
});

test("an app stops following whenever it wants", async ({
  world: { project, run },
}) => {
  const sandbox = await createSandbox({ purgatory: PURGATORY, project });

  const followers = async () => {
    const found = await run("/usr/bin/pgrep", [
      "-f",
      `logs ${sandbox.id} --follow`,
    ]);

    return found.stdout;
  };

  const stop = new AbortController();
  const { signal } = stop;
  const events = sandbox.events({ signal });

  await expect(events.next()).resolves.toMatchObject({
    value: { event: "created" },
  });
  await expect(followers()).resolves.not.toBe("");

  const waiting = events.next();
  stop.abort();

  await expect(waiting).resolves.toMatchObject({ done: true });
  await expect(followers()).resolves.toBe("");
  await expect(sandbox.events({ signal }).next()).resolves.toMatchObject({
    done: true,
  });

  const left = sandbox.events();
  await left.next();
  await left.return();

  await expect(followers()).resolves.toBe("");

  await sandbox.run("exit 5");
  const ended = sandbox.events({ only: ["ended"] });

  await expect(ended.next()).resolves.toMatchObject({ value: { status: 5 } });

  await ended.return();

  await expect(
    followEvents({ purgatory: "/no/purgatory", project }).next()
  ).rejects.toThrow("ENOENT");
});

test("an app hears what happens from now on in all sandboxes", async ({
  world: { project },
}) => {
  const options = { purgatory: PURGATORY, project };
  const sandbox = await createSandbox(options);
  const events = followEvents(options);
  const next = events.next();

  await expect
    .poll(
      async () => {
        await sandbox.run("true");

        return await Promise.race([next, setImmediate()]);
      },
      { timeout: 50_000 }
    )
    .toMatchObject({ value: { sandbox: sandbox.id } });

  await expect(next).resolves.not.toMatchObject({
    value: { event: "created" },
  });

  await events.return();
});
