import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { connect } from "node:net";
import nodePath from "node:path";
import { env as own, getActiveResourcesInfo, platform } from "node:process";
import { text } from "node:stream/consumers";
import { setImmediate } from "node:timers/promises";

import { chat, toolDefinition } from "@tanstack/ai";
import { claudeCodeText } from "@tanstack/ai-claude-code";
import {
  defineSandbox,
  watchWorkspace,
  withSandbox,
} from "@tanstack/ai-sandbox";
import { expect, vi } from "vite-plus/test";

import { execCall } from "../../packages/purgatory/src/commands.ts";
import {
  createSandbox,
  listSandboxes,
  openSandbox,
} from "../../packages/purgatory/src/index.ts";
import {
  purgatorySandbox,
  withPurgatoryBridge,
} from "../../packages/purgatory/src/tanstack-ai.ts";
import { startRelay } from "../../packages/purgatory/src/tanstack-ai/relay.ts";
import { takeApart } from "../../packages/purgatory/src/tanstack-ai/take-apart.ts";
import { PURGATORY } from "../build-purgatory.ts";
import { cloneParts, hasMachines, isInMachines } from "../machine/parts.ts";
import { claudeEnv, isInstalled, PROMPT } from "../model.ts";
import { test } from "../world.ts";

const IS_LINUX = platform === "linux";

const REFUSED = IS_LINUX
  ? /exists|No such file|Read-only/u
  : "Operation not permitted";

test("TanStack AI handles files in the sandbox", async ({ world }) => {
  const { env, notes, project } = world;
  const provider = purgatorySandbox({ purgatory: PURGATORY, project });
  const { fs, process } = await provider.create({});
  const bytes = new Uint8Array([0, 255, 10, 0]);

  await expect(fs.read("/workspace/notes.txt")).resolves.toBe("original\n");

  await fs.write("/workspace/a/it's $new/file", bytes);

  await expect(fs.readBytes("a/it's $new/file")).resolves.toStrictEqual(
    Buffer.from(bytes)
  );

  await fs.mkdir("/workspace/a/b/c");
  await fs.rename("/workspace/a/it's $new/file", "/workspace/a/moved\nfile");
  const entries = await fs.list("/workspace/a");

  expect(
    entries.toSorted((a, b) => a.name.localeCompare(b.name))
  ).toStrictEqual([
    { name: "b", path: "/workspace/a/b", type: "dir" },
    { name: "it's $new", path: "/workspace/a/it's $new", type: "dir" },
    { name: "moved\nfile", path: "/workspace/a/moved\nfile", type: "file" },
  ]);

  await fs.write("/workspace/..data", "dots\n");

  await expect(fs.read("/workspace/..data")).resolves.toBe("dots\n");

  await fs.remove("/workspace/a");

  await expect(fs.exists("/workspace/a")).resolves.toBeFalsy();
  await expect(fs.read("/workspace/a")).rejects.toThrow("No such file");

  await process.exec(`ln -s '${project}' out; ln -s '${env.HOME}' home`);

  await expect(fs.write("/workspace/out/notes.txt", "x")).rejects.toThrow(
    REFUSED
  );
  await expect(fs.read("/workspace/out/notes.txt")).rejects.toThrow(REFUSED);
  await expect(fs.write("/workspace/home/new", "x")).rejects.toThrow(REFUSED);
  await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");
});

test("TanStack AI runs commands in the sandbox", async ({ world }) => {
  const { purgatory, project, run } = world;

  const provider = purgatorySandbox({
    env: { ALWAYS: "1" },
    listen: [38_917],
    purgatory: PURGATORY,
    project,
  });

  const sandbox = await provider.create({ env: { FROM_CREATE: "2" } });
  await sandbox.env.set({ LATER: "3" });
  await sandbox.fs.mkdir("/workspace/src");

  const ran = await sandbox.process.exec(
    'echo $ALWAYS$FROM_CREATE$LATER$ONCE; basename "$PWD"; echo oops >&2; exit 3',
    { cwd: "/workspace/src", env: { ONCE: "4" } }
  );

  expect(ran).toStrictEqual({
    exitCode: 3,
    stderr: "oops\n",
    stdout: "1234\nsrc\n",
  });

  const cat = await sandbox.process.spawn("cat; exit 4");
  await cat.stdin.write("hello\n");
  await cat.stdin.end();

  await expect(text(cat.stdout)).resolves.toBe("hello\n");
  await expect(cat.wait()).resolves.toBe(4);

  await expect(
    sandbox.process.exec("sleep 60", { signal: AbortSignal.timeout(300) })
  ).rejects.toThrow("aborted");

  const stop = new AbortController();

  const aborted = await sandbox.process.spawn("echo up; sleep 60", {
    signal: stop.signal,
  });

  let heard = "";

  for await (const part of aborted.stdout) {
    heard += part;
    stop.abort();
  }

  expect(heard).toBe("up\n");
  await expect(aborted.wait()).resolves.toBe(143);

  const deaf = await sandbox.process.spawn("exec 0<&-; sleep 0.2");
  await deaf.stdin.write("x".repeat(1_000_000));

  await expect(deaf.wait()).resolves.toBe(0);

  const parent = await sandbox.process.spawn(
    `/usr/bin/perl -e 'use POSIX; if (!fork) { setsid; sleep 60 }'`
  );

  await expect(parent.wait()).resolves.toBe(0);

  const left = await sandbox.process.exec(
    `echo said; /usr/bin/perl -e 'use POSIX; if (!fork) { setsid; sleep 60 }'`
  );

  expect(left).toStrictEqual({ exitCode: 0, stderr: "", stdout: "said\n" });

  const late = sandbox.process.exec(
    `echo said; /usr/bin/perl -e 'use POSIX; $| = 1; if (!fork) { setsid; select undef, undef, undef, 0.6; print "late"; sleep 60 }'`
  );

  await expect
    .poll(async () => {
      const found = await run("/usr/bin/pgrep", ["-f", `exec ${sandbox.id}`]);

      return found.stdout;
    })
    .toBe("");

  await setImmediate();
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);

  await expect(late).resolves.toMatchObject({ stdout: "said\n" });

  const chosen = await sandbox.process.exec('echo "$TMPDIR $NO_PROXY"', {
    env: { NO_PROXY: ".internal", TMPDIR: "/some/dir" },
  });

  expect(chosen.stdout).toBe("/some/dir .internal\n");

  const elsewhere = await sandbox.process.exec('echo "$PATH"', {
    env: { PATH: "/usr/bin:/bin" },
  });

  expect(elsewhere.stdout).toBe("/usr/bin:/bin\n");

  const { args } = execCall({ env: { PATH: own.PATH ?? "" } }, "id", "true");

  expect(args).toContain("PATH");

  const loader = {
    DYLD_LIBRARY_PATH: "./lib",
    LD_LIBRARY_PATH: "./lib:",
    NODE_OPTIONS: "--require=./a.cjs",
  };

  const loading = execCall({ env: loader }, "id", "true");

  expect(loading.env).toStrictEqual({ ...own });
  expect(loading.args).toContain("LD_LIBRARY_PATH=./lib:");

  const loaded = await sandbox.process.exec('echo "$LD_LIBRARY_PATH"', {
    env: loader,
  });

  expect(loaded.stdout).toBe("./lib:\n");

  const passed = await sandbox.process.exec('touch "$TMPDIR/x"', {
    env: { TMPDIR: own.TMPDIR ?? "/tmp" },
  });

  expect(passed.exitCode).toBe(0);

  const sleeper = await sandbox.process.spawn("echo up; sleep 60");
  await sleeper.stdout[Symbol.asyncIterator]().next();
  await sleeper.kill("SIGKILL");

  await expect(sleeper.wait()).resolves.toBe(143);

  const server = await sandbox.process.spawn(
    "printf 'HTTP/1.0 200 OK\\r\\nContent-Length: 6\\r\\n\\r\\nserved' | nc -l 127.0.0.1 38917"
  );

  const { url } = await sandbox.ports.connect(38_917);

  await expect
    .poll(async () => {
      const response = await fetch(url).catch(() => null);

      return await response?.text();
    })
    .toBe("served");

  await server.wait();

  await expect(sandbox.ports.connect(38_918)).rejects.toThrow("38918");

  const again = purgatorySandbox({ purgatory: PURGATORY, project });
  const resumed = await again.resume({ id: sandbox.id });

  await expect(resumed?.fs.exists("/workspace/src")).resolves.toBeTruthy();

  await resumed?.process.spawn("sleep 60");
  await resumed?.destroy();
  await again.destroy({ id: sandbox.id });

  await expect(again.resume({ id: sandbox.id })).resolves.toBeNull();

  const list = await purgatory("list");

  expect(list.stdout).toBe("");
});

test("what a process wrote is there after it ended", async ({ world }) => {
  const { project } = world;
  const provider = purgatorySandbox({ purgatory: PURGATORY, project });
  const sandbox = await provider.create({});

  const ended = await sandbox.process.spawn(
    "printf 'ü hello'; printf oops >&2; exit 19"
  );

  await expect(ended.wait()).resolves.toBe(19);
  await expect(text(ended.stdout)).resolves.toBe("ü hello");
  await expect(text(ended.stderr)).resolves.toBe("oops");

  const long = await sandbox.process.spawn("seq 100000");
  const output = await text(long.stdout);

  expect(output.endsWith("\n100000\n")).toBeTruthy();
  expect(output).toHaveLength(588_895);
  await expect(long.wait()).resolves.toBe(0);
});

test("whoever gave up gets no sandbox", async ({ world }) => {
  const { purgatory, project } = world;
  const provider = purgatorySandbox({ purgatory: PURGATORY, project });
  const stop = new AbortController();
  const late = provider.create({ signal: stop.signal });
  stop.abort(new Error("enough"));

  await expect(late).rejects.toThrow("enough");
  await expect(provider.create({ signal: stop.signal })).rejects.toThrow(
    "enough"
  );

  const list = await purgatory("list");

  expect(list.stdout).toBe("");
});

const watchers = () =>
  getActiveResourcesInfo().filter((name) => name === "FSEventWrap");

test("a deleted sandbox is no longer watched", async ({ world }) => {
  const { project } = world;
  const provider = purgatorySandbox({ purgatory: PURGATORY, project });
  const { destroy, fs } = await provider.create({});
  const before = watchers();
  await fs.watch?.("/workspace", () => {});

  expect(watchers().length).toBeGreaterThan(before.length);

  await destroy();

  await expect.poll(watchers).toStrictEqual(before);
});

test("a command can't fill the memory of the app, or keep it waiting", async ({
  world: { project, run },
}) => {
  const provider = purgatorySandbox({ purgatory: PURGATORY, project });
  const { fs, id, process } = await provider.create({});
  const tooLong = "longer than 128 MB";

  await expect(
    process.exec("head -c 140000000 /dev/zero; sleep 60")
  ).rejects.toThrow(tooLong);
  await expect
    .poll(async () => {
      const found = await run("/usr/bin/pgrep", ["-f", `exec ${id}`]);

      return found.stdout;
    })
    .toBe("");

  await process.exec(
    `mkfifo pipe; dd if=/dev/zero of=long bs=1 count=0 seek=140000000
git init -q; git add notes.txt; echo more >> notes.txt; git config diff.external 'sleep 60;'`
  );

  await expect(fs.readBytes("long")).rejects.toThrow(tooLong);

  const [soon, later] = [AbortSignal.timeout(500), AbortSignal.timeout(3000)];

  // oxlint-disable-next-line landmines/no-test-doubles -- The real limit is longer than a test may take.
  const limit = vi
    .spyOn(AbortSignal, "timeout")
    .mockReturnValueOnce(soon)
    .mockReturnValueOnce(later);

  await expect(fs.read("pipe")).rejects.toThrow("aborted");

  await expect(process.exec("git diff 'notes.txt'")).rejects.toThrow("aborted");

  limit.mockRestore();
});

test("an answer that a command changed on its way is no answer", () => {
  const whole = "0 3 2\nouter1 0 0\n";

  expect(takeApart(Buffer.from(whole))).toStrictEqual([
    { exitCode: 0, stderr: "er", stdout: "out" },
    { exitCode: 1, stderr: "", stdout: "" },
  ]);

  for (const added of ["x", "x\n", "0 -9 0\n", "0 9 9\n", "0 1\n", "\n"]) {
    expect(takeApart(Buffer.from(`${whole}${added}`))).toStrictEqual([]);
  }
});

test("many changed files don't start many processes", async ({ world }) => {
  const { purgatory, project } = world;
  const provider = purgatorySandbox({ purgatory: PURGATORY, project });
  const sandbox = await provider.create({});
  const events = new Map<string, string>();
  const { promise: allSeen, resolve } = Promise.withResolvers<null>();

  const watching = await watchWorkspace(sandbox, {
    onEvent: ({ path, type }) => {
      events.set(path, type);

      if (events.size === 301) {
        resolve(null);
      }
    },
  });

  await sandbox.process.exec(
    `for i in $(seq 300); do echo > "new
$i"; done; rm notes.txt`
  );

  await allSeen;

  expect(events.get("/workspace/new\n300")).toBe("create");
  expect(events.get("/workspace/notes.txt")).toBe("delete");

  await watching.stop();
  const log = await purgatory("logs", sandbox.id, "--json");

  expect(log.stdout.match(/"started"/gu)?.length).toBeLessThan(30);

  const asked = sandbox.fs.exists("new\n1").catch(() => "stopped");
  await setImmediate();
  const late = sandbox.fs.exists("new\n1");

  const ended = await Promise.allSettled([sandbox.destroy(), late]);

  expect(ended).toMatchObject([
    { status: "fulfilled" },
    { reason: { message: `purgatory: the sandbox ${sandbox.id} is gone` } },
  ]);

  expect(["stopped", true]).toContain(await asked);
});

test("the diffs of many files don't start many processes", async ({
  world,
}) => {
  const { git, purgatory, project } = world;
  await git("init", "--quiet");
  await git("add", ".");
  await git("commit", "--quiet", "--message", "first");
  const provider = purgatorySandbox({ purgatory: PURGATORY, project });
  const { id, process } = await provider.create({});

  await process.exec(
    `echo changed >> notes.txt; echo ignored > .gitignore; for i in $(seq 100); do echo "$i" > "it's $i"; git add .; done`
  );

  const asked = Array.from(
    { length: 100 },
    (_, index) => `git diff 'HEAD' -- 'it'\\''s ${index + 1}'`
  );

  const cwd = "/workspace";

  const [notes, ignored, lost, ...patches] = await Promise.all(
    [
      "git diff 'HEAD' -- 'notes.txt'",
      "git check-ignore -q -- 'notes.txt'",
      "git show 'HEAD':'nowhere'",
      ...asked,
    ].map(async (command) => await process.exec(command, { cwd }))
  );

  expect(notes?.stdout).toContain("\n original\n+changed\n");
  expect(ignored).toStrictEqual({ exitCode: 1, stderr: "", stdout: "" });
  expect(lost).toMatchObject({ exitCode: 128, stdout: "" });
  expect(lost?.stderr).toContain("nowhere");
  expect(patches.map(({ stdout }) => stdout.split("\n+").at(-1))).toStrictEqual(
    asked.map((_, index) => `${index + 1}\n`)
  );

  const log = await purgatory("logs", id, "--json");

  expect(log.stdout.match(/"started"/gu)?.length).toBeLessThan(6);
});

test("whoever stops asking whether a file exists doesn't wait for others", async ({
  world,
}) => {
  const { purgatory, project } = world;
  const provider = purgatorySandbox({ purgatory: PURGATORY, project });
  const { fs, id } = await provider.create({});
  const stop = new AbortController();
  const others = fs.exists("notes.txt");
  const stopped = fs.exists("notes.txt", { signal: stop.signal });
  const order: string[] = [];

  const heard = Promise.all([
    others.then(() => order.push("others")),
    stopped.catch(() => order.push("stopped")),
  ]);

  stop.abort();

  await expect(
    fs.exists("notes.txt", { signal: AbortSignal.abort() })
  ).rejects.toThrow("aborted");

  await heard;

  expect(order).toStrictEqual(["stopped", "others"]);
  await expect(others).resolves.toBeTruthy();

  const log = await purgatory("logs", id, "--json");

  expect(log.stdout.match(/"started"/gu)).toHaveLength(1);
});

test("a folder that nobody may read doesn't end the app", async ({ world }) => {
  const { project } = world;
  const provider = purgatorySandbox({ purgatory: PURGATORY, project });
  const { fs, process } = await provider.create({});
  const heard: string[] = [];

  const watching = await fs.watch?.("/workspace", ({ path }) => {
    heard.push(path);
  });

  await process.exec("(umask 777; mkdir closed; echo > shut); ln -s loop loop");

  await expect.poll(() => heard).toContain("/workspace/closed");

  await process.exec("chmod 700 closed; mkdir -p new/deep; echo > new/deep/x");

  await expect.poll(() => heard).toContain("/workspace/new/deep/x");

  await process.exec("mv new moved; echo > moved/deep/y; echo > closed/z");

  await expect.poll(() => heard).toContain("/workspace/moved/deep/y");
  await expect.poll(() => heard).toContain("/workspace/closed/z");

  await watching?.stop();
});

test("a policy can't promise what Purgatory doesn't do", async ({ world }) => {
  const { project } = world;

  const provider = purgatorySandbox({
    allow: ["npm"],
    purgatory: PURGATORY,
    project,
  });

  await expect(
    provider.create({ policy: { capabilities: { network: "deny" } } })
  ).rejects.toThrow("policy");
  await expect(
    provider.create({
      policy: { capabilities: { fileWrite: "allow" }, default: "deny" },
    })
  ).rejects.toThrow("policy");
  await expect(
    provider.create({
      policy: { capabilities: { network: "allow" }, default: "deny" },
    })
  ).rejects.toThrow("policy");
  await expect(
    provider.create({
      policy: {
        capabilities: { fileWrite: "allow", network: "allow" },
        default: "deny",
      },
    })
  ).resolves.toMatchObject({ provider: "purgatory" });
});

test.skipIf(!hasMachines)(
  "TanStack AI works in a virtual machine that stays on",
  async ({ world: { logs, project, purgatory } }) => {
    await cloneParts(nodePath.dirname(logs));
    const options = { project, listen: [38_921], purgatory: PURGATORY };
    const provider = purgatorySandbox({ ...options, vm: true });
    const { destroy, fs, id, ports, process } = await provider.create({});
    const heard: string[] = [];
    const ended = new AbortController();

    const watching = await fs.watch?.("/workspace", ({ path }) => {
      heard.push(path);
    });

    await process.spawn(
      "nohup python3 -m http.server 38921 --bind 127.0.0.1 > server.log 2>&1 &"
    );
    await fs.write("/workspace/a/b.txt", "made\n");

    const many = await Promise.all(
      Array.from({ length: 80 }, async () => await fs.read("a/b.txt"))
    );

    expect(new Set(many)).toStrictEqual(new Set(["made\n"]));
    await expect.poll(() => heard).toContain("/workspace/a/b.txt");
    await expect(process.exec("uname")).resolves.toMatchObject({
      stdout: "Linux\n",
    });

    await watching?.stop();
    const { url } = await ports.connect(38_921);

    await expect
      .poll(async () => {
        const response = await fetch(`${url}/a/b.txt`).catch(() => null);

        return await response?.text();
      })
      .toBe("made\n");

    const stuck = Array.from({ length: 12 }, async () => {
      await process.exec("sleep 600", { signal: ended.signal });
    });

    await expect(
      process.exec("true", { signal: AbortSignal.timeout(500) })
    ).rejects.toThrow("timeout");

    await expect(fs.read("a/b.txt")).resolves.toBe("made\n");

    ended.abort();
    await Promise.allSettled(stuck);

    await expect(process.exec("true")).resolves.toMatchObject({ exitCode: 0 });

    await purgatory("vm", "stop", id);

    const again = purgatorySandbox({ ...options, vm: true });

    const [resumed] = await Promise.all([
      again.resume({ id }),
      again.resume({ id }),
    ]);

    await expect(resumed?.fs.list("/workspace/a")).resolves.toStrictEqual([
      { name: "b.txt", path: "/workspace/a/b.txt", type: "file" },
    ]);

    await destroy();

    await expect(listSandboxes(options)).resolves.toStrictEqual([]);

    const plain = await createSandbox(options);

    await expect(again.resume({ id: plain.id })).rejects.toThrow("machine");

    await again.destroy({ id: plain.id });

    await expect(listSandboxes(options)).resolves.toStrictEqual([]);
  }
);

const serve = async (name: string) => {
  const server = createServer((asked, answer) => {
    answer.write(`${name} ${asked.method} ${asked.url} `);
    asked.pipe(answer);
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();

  return {
    server,
    url: new URL(
      `http://127.0.0.1:${address instanceof Object ? address.port : 0}/mcp`
    ),
  };
};

test("one port leads to the tools of several runs, and to nothing else", async () => {
  const relay = await startRelay();
  const [one, two] = [await serve("one"), await serve("two")];

  const ask = async ({ url }: typeof one) => {
    const answer = await fetch(relay.urlOf(url), {
      body: "hi",
      method: "POST",
    });

    return await answer.text();
  };

  relay.open(Number(one.url.port));

  await expect(ask(one)).resolves.toBe("one POST /mcp hi");
  await expect(ask(two)).resolves.toBe("");

  relay.open(Number(two.url.port));

  await expect(Promise.all([ask(one), ask(two)])).resolves.toStrictEqual([
    "one POST /mcp hi",
    "two POST /mcp hi",
  ]);

  const { hostname, pathname, port } = new URL(relay.urlOf(one.url));
  const odd = connect(Number(port), hostname);
  odd.write(
    `GET ${pathname} HTTP/1.1\r\nHost: a\r\nConnection: close\r\nTrailer: x\r\n\r\n`
  );

  await expect(text(odd)).resolves.toContain("one GET /mcp");

  relay.close(Number(one.url.port));

  await expect(ask(one)).resolves.toBe("");

  two.server.close();
  two.server.closeAllConnections();

  await expect(ask(two)).rejects.toThrow("fetch failed");

  relay.end();
  one.server.close();
});

const places = [
  { name: "the sandbox", skips: !isInstalled("claude"), vm: false },
  { name: "a virtual machine", skips: !isInMachines("claude"), vm: true },
];

test.for(places)(
  "Claude Code of TanStack AI works in $name and calls a tool of the app",
  async ({ skips, vm }, { skip, world }) => {
    skip(skips);
    const { logs, model, notes, project } = world;

    if (vm) {
      await cloneParts(nodePath.dirname(logs));
    }

    const steps = [
      {
        arguments: JSON.stringify({
          command: "echo changed > notes.txt",
          description: "Run the script",
        }),
        name: "Bash",
      },
      { arguments: "{}", name: "mcp__tanstack__get_word" },
    ];

    model.on({ userMessage: PROMPT }, () => {
      const call = steps.shift();

      return call === undefined ? { content: "done" } : { toolCalls: [call] };
    });

    const getWord = toolDefinition({
      description: "Gets the word.",
      name: "get_word",
    }).server(() => "marzipan");

    const changed: string[] = [];
    let id = "";

    const provider = purgatorySandbox({
      allow: [`localhost:${Number(new URL(model.url).port)}`],
      purgatory: PURGATORY,
      project,
      vm,
    });

    const sandbox = defineSandbox({
      provider,
      hooks: {
        onFile: (event) => {
          changed.push(event.path);
        },
        onReady: (handle) => {
          ({ id } = handle);
        },
      },
      id: "test",
      workspace: { source: { type: "none" } },
    });

    const { chunks, text: said } = await chat({
      adapter: claudeCodeText("claude-sonnet-5-5", {
        env: {
          ...claudeEnv(model.url),
          ENABLE_TOOL_SEARCH: "false",
        },
      }),
      messages: [{ content: PROMPT, role: "user" }],
      middleware: [withSandbox(sandbox), withPurgatoryBridge],
      stream: false,
      threadId: "test",
      tools: [getWord],
    });

    expect(said).toBe("done");
    expect(JSON.stringify(chunks)).toContain("marzipan");
    await expect.poll(() => changed).toContain("/workspace/notes.txt");
    await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");

    const opened = await openSandbox(id, { purgatory: PURGATORY, project });
    const { changes } = await opened.changes();
    const changedNotes = changes.find((change) => change.path === "notes.txt");

    expect(changedNotes?.patch).toContain("-original\n+changed\n");

    await provider.destroy({ id });
  }
);

test("a sandbox of TanStack AI is logged as its options say", async ({
  world: { logs, purgatory, project },
}) => {
  const provider = purgatorySandbox({
    logOutput: true,
    purgatory: PURGATORY,
    project,
  });

  const sandbox = await provider.create({});
  await sandbox.process.exec("echo said");
  await sandbox.destroy();
  const { stdout } = await purgatory("logs", "--json");

  expect(stdout).toContain("said\\n");
  expect(stdout).toContain('"discarded"');
  await expect(readdir(logs)).resolves.toHaveLength(1);
});
