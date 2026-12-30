---
title: Scripts and TypeScript
description: Use Purgatory from shell scripts, from TypeScript, and with Effect, TanStack AI, or Pi Durable.
---

## Scripts

Each step of `purgatory run` also has its own command:

```sh
purgatory create --json     # prints the ID and the path of the copy
purgatory exec ID npm test
purgatory diff ID --json
purgatory accept ID         # or: purgatory discard ID
```

`purgatory exec` returns the exit status of the command, or one of these:

| Exit status | Meaning |
| --- | --- |
| 125 | Purgatory failed, or the program cannot run |
| 127 | The program does not exist |
| 128 plus signal number | That signal ended the command |

While a command runs in a sandbox, you cannot accept or discard that sandbox.

If Purgatory fails, it prints the problem and a fix. In a script, it also prints a code:

```text
purgatory: There is no sandbox ab.
   code: unknown_sandbox
   fix: 'purgatory list' shows all sandboxes.
```

The text can change in a new version, but the code stays the same. These are the most useful ones:

| Code | Meaning |
| --- | --- |
| `project_changed` | The project changed after Purgatory copied it. Accept with `--merge` |
| `conflict` | You and the sandbox changed the same lines, or the same file in another way |
| `review_outdated` | Something changed after you read the changes. Read them again |
| `partly_accepted` | The project changed during the accept. The other changes are still in the sandbox |
| `nothing_to_accept` | The sandbox has no such change |
| `still_running` | A command still runs in the sandbox, its [virtual machine is on](../virtual-machines/#keep-the-machine-on), or the setup of virtual machines runs |
| `unknown_sandbox` | You accepted or discarded the sandbox, or it never existed |
| `cannot_copy` | Purgatory cannot copy this project |
| `no_login` | A key or a login that the command should use is missing or too old |
| `sandbox_unavailable` | This machine lacks something that the sandbox needs |
| `vm_not_ready` | The parts for [virtual machines](../virtual-machines/) are missing |
| `not_agreed` | Nobody agreed to the downloads for virtual machines, or to what `purgatory uninstall --purge` deletes |

## Read changes as JSON

`purgatory diff --json` prints one JSON object:

```json
{
  "sandbox": "35c025014e96",
  "digest": "9b74c989…",
  "changes": [{ "path": "src/app.ts", "change": "changed", "kind": "file", "patch": "…" }],
  "needs_merge": ["src/app.ts"],
  "refused": [],
  "left_out": [".env"],
  "commits": []
}
```

| Field | Meaning |
| --- | --- |
| `digest` | Identifies exactly these changes, for `purgatory accept --digest` |
| `needs_merge` | You changed these files too, so `purgatory accept` needs `--merge` |
| `refused` | Files that `purgatory accept` refuses, even with `--merge` |
| `left_out` | Files that Purgatory [never copies back](../review/#what-is-never-copied-back) |
| `commits` | Commits that exist only in the sandbox |

If Purgatory cannot show a change as a patch, such as for a binary file, the change has `"not_shown": true`.

To accept only what your program read, pass the digest back:

```sh
purgatory accept ID --digest DIGEST
```

If anything changed since then, Purgatory accepts nothing and exits with 125.

## TypeScript

```sh
npm install @ueberbrot/purgatory    # or: bun add @ueberbrot/purgatory
```

The package brings the `purgatory` program for your system. It works with Bun and with Node.js 22 or later. You can use it on its own, with [Effect](#effect), with [TanStack AI](#tanstack-ai), or with [Pi Durable](#pi-durable).

```ts
import { createSandbox } from "@ueberbrot/purgatory";

await using sandbox = await createSandbox({
  project: "/Users/me/my-project",
  allow: ["npm"],
});

const { exitCode, stderr } = await sandbox.run("npm update && npm test");

if (exitCode === 0) {
  await sandbox.accept(await sandbox.changes());
} else {
  console.error(stderr);
}
```

`await using` deletes the sandbox at the end of the block. To keep it, write `const sandbox` instead. Another program can continue with `openSandbox(id)`, and you can use `purgatory diff` and `purgatory accept`.

### Sandboxes

`createSandbox` and `openSandbox` return the same object:

| Member | What it does |
| --- | --- |
| `run(command, options)` | Runs a command. Returns `exitCode`, `stdout`, and `stderr` |
| `spawn(command, options)` | Starts a command, and gives you its input and output while it runs |
| `changes()` | Returns the changes, the commits, and their `digest` |
| `accept(changes, options)` | Accepts what you read, or only its `paths`. Takes `merge` or `branch` |
| `discard()` | Ends the commands and deletes the sandbox |
| `events(options)` | Streams [log](../logs/) events, such as blocked hosts |
| `id`, `path`, `project` | The sandbox ID, the folder of the copy, and the original project |

A command is a line for `/bin/sh`, or a list that no shell reads. Use a list for values that you do not control:

```ts
await sandbox.run(["git", "commit", "--message", title]);
```

A command that fails does not throw. If Purgatory refuses something, it throws a `PurgatoryError`. Its `fix` tells what to do, and its `code` is one of the [codes above](#scripts).

`accept` needs the result of `changes`. If a command changed something after you read it, Purgatory accepts nothing and throws.

### Options

All options are optional. They apply to each command of the sandbox:

| Option | Meaning |
| --- | --- |
| `project` | The project folder. The default is the folder in which your app runs |
| `allow` | Hosts, [groups](../network/#hosts), and local ports |
| `auth` | Logins to lend: `codex`, `ssh`, or `ssh-push` |
| `keys` | [Keys](../network/#keys-and-tokens) that commands use without seeing them |
| `env` | Environment variables |
| `listen` | Local ports on which commands can serve |
| `log`, `logOutput` | What Purgatory [logs](../logs/) |
| `vm` | `true` runs the commands in a [virtual machine](#virtual-machines) |
| `purgatory` | The path to another `purgatory` program |

To use the same options in several places, write them with `sandboxOptions`. You need no type of your own:

```ts
import { createSandbox, sandboxOptions } from "@ueberbrot/purgatory";

const options = sandboxOptions({ allow: ["npm"], keys: ["GH_TOKEN"] });

const sandbox = await createSandbox({ ...options, project: "/Users/me/my-project" });
```

`run` and `spawn` also take `allow`, `auth`, `env`, `keys`, and `listen` for one command, and `cwd` and `signal`. `run` takes `input`:

```ts
await sandbox.run("npm publish --dry-run", {
  cwd: "packages/core",
  allow: ["npm"],
  signal: AbortSignal.timeout(60_000),
});
```

### Keys

Pass a key by the name of its variable. The command gets a placeholder, and only the hosts of the key get the real one:

```ts
const sandbox = await createSandbox({
  allow: ["npm"],
  keys: [
    "OPENAI_API_KEY", // from process.env, or from `purgatory key set`
    { name: "MY_TOKEN", value: await readSecret(), hosts: ["api.example.com"] },
  ],
});
```

TypeScript suggests the [names that Purgatory knows](../network/#keys-and-tokens). For any other name, it asks for `hosts`.

To run Codex with your ChatGPT login instead of an API key, pass `auth: ["codex"]`.

### Virtual machines

With `vm: true`, a sandbox gets a [Linux virtual machine](../virtual-machines/). It needs some parts once for each Mac. Read what is missing, ask the user, and then get it:

```ts
import { createSandbox, planMachines, setUpMachines } from "@ueberbrot/purgatory";

const plan = await planMachines({ agents: ["codex"] });

if (!plan.isDone && (await askUser(plan.downloads, plan.downloadBytes))) {
  await setUpMachines(plan, {
    onProgress: ({ part, stage, done, of }) => console.log(part, stage, done, of),
  });
}

const sandbox = await createSandbox({ vm: true });
```

`planMachines` downloads nothing. `setUpMachines` gets only what the plan names. If something else is missing by then, it throws an error with the code `not_agreed`. To stop it, pass a `signal`. The next setup continues where it stopped.

One command at a time runs in a machine. To run several at once, or a server in the background, let the machine stay on:

```ts
await sandbox.startMachine({ listen: [3000] });
await sandbox.run("nohup npm run dev > dev.log 2>&1 &");
const [tests, types] = await Promise.all([
  sandbox.run("npm test"),
  sandbox.run("npm run typecheck"),
]);
await sandbox.stopMachine();
```

Everything in the machine shares the options of the sandbox and of `startMachine`. The machine turns off when your app ends. Before you accept the changes, call `stopMachine` and read the changes again.

### Events

TypeScript knows the fields of each event. With `only`, you get only the events that you name:

```ts
for await (const { host, reason } of sandbox.events({ only: ["blocked"] })) {
  console.log(`blocked: ${host} (${reason})`);
}
```

The `reason` is a fixed word, such as `not_allowed` or `not_public`. When a command ends, the `ended` event has the list `refused`. It holds everything that Purgatory blocked, with the reason, and the allowed hosts that did not answer. It also has what the list `blocked` leaves out, such as plain HTTP. It names at most 20 of each kind. If there are none, the list is missing.

The loop runs until the sandbox is gone. To stop earlier, leave the loop or pass a `signal`. `followEvents` streams the events of all sandboxes, and `listSandboxes` returns all of them. For a sandbox with a virtual machine, `machine` is `on` or `off`.

### MCP client

Your app can also use the [tools and events](../coding-agents/#connect-an-agent-over-mcp) that agents get over MCP. For that, install the MCP SDK too:

```sh
npm install @ueberbrot/purgatory @modelcontextprotocol/client@^2.6.0
```

```ts
import { connectPurgatoryMcp } from "@ueberbrot/purgatory/mcp";

await using server = await connectPurgatoryMcp({ project: "." });
const exits = await server.subscribe("sandbox.process_exited", {
  delivery: "push",
  onGap: () => console.warn("Refresh the sandbox list"),
});

const result = await server.call("run", { command: "npm test" }, {
  onprogress: (step) => console.log(step.message),
});
if (result.isError) throw new Error(JSON.stringify(result.content));

for await (const { data } of exits) {
  console.log(data.sandbox, data.status);
  console.log(await server.preview(data.sandbox));
  break;
}
```

Subscribe before you start the work, or you miss the first events. A subscription also takes `delivery: "poll"`, a `sandbox` to filter by, and a `cursor` to continue from. To stop it, leave the loop or call `cancel()`.

`server.call` knows the arguments of each tool. A tool that fails does not throw, so look at `isError` first. With `vm: true`, the server also has the tools `setup_vm`, `start_vm`, and `stop_vm`.

To accept changes, call the tool `diff`, read the patches, and then call `accept` on the same connection:

```ts
const diff = await server.call("diff", { sandbox: id });
// Read the patches in diff.content, and then:
await server.call("accept", { sandbox: id });
```

`server.state(id)`, `server.preview(id)`, and `server.logs(id)` read the [resources of a sandbox](../coding-agents/#live-updates). A preview is not enough to accept. To watch the sandboxes of other programs, pass `readOnly: true`. For other features of the SDK, use `server.client`.

The sandboxes stay when you close the connection.

### Effect

[Effect](https://effect.website) 4.2 or later has its own package:

```sh
npm install @ueberbrot/purgatory-effect effect
```

The sandbox is a service. At the end of its scope, Purgatory stops what still runs and deletes the sandbox. If somebody else uses the sandbox at that time, it stays, and your program logs a warning:

```ts
import { Sandbox } from "@ueberbrot/purgatory-effect";
import { Effect } from "effect";

const update = Effect.gen(function* () {
  const sandbox = yield* Sandbox;
  const { exitCode } = yield* sandbox.run("npm update && npm test");

  if (exitCode === 0) {
    const read = yield* sandbox.changes;

    yield* sandbox.accept(read).pipe(
      Effect.catchReason("PurgatoryError", "project_changed", () =>
        sandbox.accept(read, { merge: true }),
      ),
    );
  }
});

await update.pipe(Effect.provide(Sandbox.layer({ allow: ["npm"] })), Effect.runPromise);
```

If you change the project while the command runs, this example keeps both sides.

`Sandbox.layer` takes the same [options](#options) as `createSandbox`. With `keep: true`, the sandbox stays, and you can review it later. To continue in a sandbox, use `Sandbox.layerOpen(id)`. If you need several sandboxes, use `Sandbox.make` and `Sandbox.open` without a layer.

The service has the same members as [the object above](#sandboxes), with these differences:

- `changes`, `discard`, and `stopMachine` are effects, not functions.
- If you interrupt `run`, for example with `Effect.timeout`, the command ends before the next effect starts.
- `spawn` needs a scope, and the command ends with that scope. Its output is a `Stream`, and its input is a `Sink`.
- `events`, `followEvents`, and `setUpMachines` return a `Stream`.
- Every failure is a `PurgatoryError`. The `_tag` of its `reason` is a code, such as [those above](#scripts). TypeScript suggests all of them. If `purgatory` cannot start, it is `system_failed`.

For a language model, the package has a toolkit with the tools `runCommand`, `readFile`, `writeFile`, and `editFile`:

```ts
import { Sandbox } from "@ueberbrot/purgatory-effect";
import { SandboxToolkit, SandboxToolkitLayer } from "@ueberbrot/purgatory-effect/ai";
import { Effect, Layer } from "effect";
import { Chat } from "effect/ai";

const fix = Effect.gen(function* () {
  const sandbox = yield* Sandbox;
  const chat = yield* Chat.empty;
  let answer = yield* chat.generateText({ prompt: "Fix the tests.", toolkit: SandboxToolkit });

  while (answer.toolCalls.length > 0) {
    answer = yield* chat.generateText({ prompt: [], toolkit: SandboxToolkit });
  }

  return yield* sandbox.changes;
});

const Tools = SandboxToolkitLayer.pipe(
  Layer.provideMerge(Sandbox.layer({ allow: ["npm"], keep: true })),
);
```

Provide `Tools` and the model of your choice to `fix`. The model cannot accept changes by itself. Read them in your program or with `purgatory diff`, and then accept them. `effect/ai` is not stable yet, so a new version of Effect can break the toolkit.

With `vm: true`, the first tool turns on the [virtual machine](#virtual-machines). Before you accept changes in the same scope, use `sandbox.stopMachine`, and read `sandbox.changes` again.

### TanStack AI

The agent and its commands run in the sandbox:

```ts
import { openSandbox } from "@ueberbrot/purgatory";
import { purgatorySandbox, withPurgatoryBridge } from "@ueberbrot/purgatory/tanstack-ai";

const options = { project: "/Users/me/my-project" };
let id = "";

const definition = defineSandbox({
  id: "my-project",
  provider: purgatorySandbox({ ...options, allow: ["claude", "npm"] }),
  workspace: { source: { type: "none" } },
  hooks: {
    onReady: (handle) => {
      id = handle.id;
    },
  },
});

await chat({
  adapter: claudeCodeText("claude-sonnet-5-5"),
  middleware: [withSandbox(definition), withPurgatoryBridge],
  stream: false,
  // …
});

const sandbox = await openSandbox(id, options);
const read = await sandbox.changes();
const paths = await letUserChoose(read.changes);
await sandbox.accept(read, { paths, merge: read.needsMerge.length > 0 });
```

`withPurgatoryBridge` lets the agent call the tools of your app. Accept the changes before TanStack AI destroys the sandbox. For a project with many folders, set `fileEvents: false` in `defineSandbox`.

With `vm: true`, the agent and its commands run in a [virtual machine](#virtual-machines) that stays on until TanStack AI destroys the sandbox or your app ends. Give the machine its agent with `planMachines({ agents: ["claude"] })`. To accept changes earlier, call `sandbox.stopMachine()` before `sandbox.changes()`. The next run turns the machine on again.

File events can arrive late, and one event can stand for several edits. In a project with more than 2,048 files and folders on macOS, some events can be missing. To see what really changed, use `sandbox.changes()`.

### Pi Durable

Pi runs outside the sandbox. Its tools do all their work inside:

```ts
import { purgatoryEnv } from "@ueberbrot/purgatory/pi-durable";

const { env, sandbox, close } = await purgatoryEnv({ allow: ["npm"] });
// Pass env to Pi Durable. After the work:
await close();
await sandbox.accept(await sandbox.changes());
```

To continue in a sandbox, pass its ID as `sandbox`. With `vm: true`, Pi's tools work in a [virtual machine](#virtual-machines), which is on until you call `close`.
