import {
  chmod,
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
} from "node:fs/promises";
import path from "node:path";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { expect } from "vite-plus/test";

import { PURGATORY } from "./build-purgatory.ts";
import {
  askFor,
  claudeEnv,
  codexEnv,
  codexModel,
  isInstalled,
  PROMPT,
} from "./model.ts";
import { test } from "./world.ts";
import type { World } from "./world.ts";

const connect = async (
  { env, program = PURGATORY, project }: World & { program?: string },
  mode: "auto" | "legacy",
  ...options: string[]
) => {
  const client = new Client(
    { name: "e2e", version: "1.0.0" },
    { versionNegotiation: { mode } }
  );

  await client.connect(
    new StdioClientTransport({
      args: ["mcp", ...options],
      command: program,
      cwd: project,
      env,
    })
  );

  return client;
};

test("the server goes on when an upgrade replaces the program", async ({
  world,
}) => {
  const program = path.join(world.env.HOME ?? "", "purgatory");
  await copyFile(PURGATORY, program);
  await copyFile(PURGATORY, `${program}-new`);
  const client = await connect({ ...world, program }, "auto");
  await rename(`${program}-new`, program);

  const ran = await client.callTool({
    arguments: { command: "echo still here" },
    name: "run",
  });

  expect(JSON.stringify(ran.content)).toContain("still here");

  await client.close();
});

for (const mode of ["auto", "legacy"] as const) {
  test(`an MCP client works in a sandbox (${mode})`, async ({ world }) => {
    const { purgatory, notes } = world;
    const client = await connect(world, mode);

    const call = async (
      name: string,
      input: Record<string, boolean | string> = {}
    ) => {
      const result = await client.callTool({ arguments: input, name });
      const [first] = result.content;

      return {
        isError: result.isError === true,
        text: first?.type === "text" ? first.text : "",
      };
    };

    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toStrictEqual([
      "run",
      "write",
      "edit",
      "accept",
      "create",
      "discard",
      "read",
      "diff",
      "logs",
    ]);

    const ran = await call("run", {
      command: "echo changed > notes.txt; echo oops >&2; exit 3",
    });

    expect(ran.isError).toBeTruthy();
    expect(ran.text).toContain("oops\n\n[Exit status 3]\n[Sandbox ");

    await expect(
      call("run", { command: "cat notes.txt" })
    ).resolves.toStrictEqual({
      isError: false,
      text: "changed\n",
    });

    const list = await call("diff", { only_list: true });

    expect(list.text).toMatch(/M notes\.txt\n$/u);

    const diff = await call("diff");

    expect(diff.text).toContain("-original\n+changed\n");
    await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");

    const story = await call("logs");
    const events = await call("logs", { format: "json" });
    const unknown = await call("logs", { format: "xml" });

    expect(story.text).toContain("✗ Failed with exit status 3");
    expect(events.text).toContain('"event":"ended","status":3');
    expect(unknown.isError).toBeTruthy();
    expect(unknown.text).toContain("It can be text, json, otel.");

    const wrong = await call("run", { cmd: "ls" });

    expect(wrong.isError).toBeTruthy();
    expect(wrong.text).toContain("It takes command,");

    const created = await call("create");
    const second = sandboxId(created.text);
    const unclear = await call("diff");

    expect(unclear.text).toContain(second);
    await expect(call("discard", { sandbox: second })).resolves.toMatchObject({
      isError: false,
    });

    const own = await purgatory("create");
    const foreign = await call("discard", { sandbox: own.stdout.trim() });

    expect(foreign.isError).toBeTruthy();

    const all = await purgatory("list");

    expect(all.stdout).toContain(own.stdout.trim());

    await expect(call("discard")).resolves.toMatchObject({ isError: false });

    await client.close();
  });
}

test("an agent accepts by itself, unless it may only read", async ({
  world,
}) => {
  const { purgatory, project } = world;
  const worker = await connect(world, "auto");
  const reader = await connect(world, "auto", "--read-only");

  const read = async (file: string) =>
    await readFile(path.join(project, file), "utf-8");

  const { tools } = await reader.listTools();

  expect(tools.map((tool) => tool.name)).toStrictEqual([
    "read",
    "diff",
    "logs",
  ]);
  await expect(callFor(reader, "diff")).resolves.toContain(
    "There is no sandbox"
  );

  await callFor(worker, "run", {
    command: "echo changed > notes.txt; echo new > new.txt",
  });

  await expect(callFor(reader, "diff")).resolves.toContain("+changed");
  await expect(
    callFor(reader, "read", { path: "notes.txt" })
  ).resolves.toContain("changed");
  await expect(callFor(reader, "accept")).rejects.toThrow("no tool accept");
  await expect(read("notes.txt")).resolves.toBe("original\n");

  await callFor(worker, "accept", { paths: ["new.txt"] });

  await expect(read("new.txt")).resolves.toBe("new\n");
  await expect(read("notes.txt")).resolves.toBe("original\n");

  await callFor(worker, "accept");

  await expect(read("notes.txt")).resolves.toBe("changed\n");
  await expect(purgatory("list")).resolves.toMatchObject({ stdout: "" });

  await purgatory("run", "sh", "-c", "echo own > notes.txt");

  await expect(callFor(reader, "diff")).resolves.toContain("+own");
  await expect(callFor(worker, "accept")).resolves.toContain("Call run first");

  await worker.close();
  await reader.close();
});

test("an agent accepts only what it has read", async ({ world }) => {
  const client = await connect(world, "auto");
  await callFor(client, "run", { command: "echo changed > notes.txt" });
  await callFor(client, "diff", { only_list: true });
  await callFor(client, "run", { command: "echo late > late.txt" });

  await expect(callFor(client, "accept")).resolves.toContain(
    "changed after you read the changes"
  );
  await expect(callFor(client, "diff")).resolves.toContain(
    'text":"Changes in sandbox '
  );
  await expect(callFor(client, "accept")).resolves.toContain(
    "Accepted 2 changes"
  );

  await client.close();
});

test("an agent can read a long diff in parts", async ({ world }) => {
  const client = await connect(world, "auto");
  await callFor(client, "run", { command: "echo 1 > a; echo 1 > b" });
  await callFor(client, "diff");
  await callFor(client, "run", { command: "echo 2 > a; echo 2 > b" });

  const part = await callFor(client, "diff", { paths: ["a"] });

  expect(part).toContain("+2");
  expect(part).not.toContain("b/b");
  await expect(callFor(client, "accept")).resolves.toContain(
    "changed after you read the changes"
  );

  await callFor(client, "diff", { paths: ["b"] });

  await expect(callFor(client, "accept")).resolves.toContain(
    "Accepted 2 changes"
  );

  await client.close();
});

test("an agent that was started again accepts only what it has read", async ({
  world,
}) => {
  const { project } = world;
  const first = await connect(world, "auto");

  const ran = await callFor(first, "run", {
    command: "echo 1 > a; echo 1 > b",
  });

  const sandbox = sandboxId(ran);
  await callFor(first, "diff");
  await callFor(first, "run", { command: "echo 2 > a" });
  await first.close();

  const second = await connect(world, "auto");

  await expect(callFor(second, "accept", { sandbox })).resolves.toContain(
    "changed after you read the changes"
  );

  await callFor(second, "diff", { only_list: true });

  await expect(callFor(second, "accept")).resolves.toContain(
    "changed after you read the changes"
  );

  await callFor(second, "diff");
  await callFor(second, "accept", { paths: ["a"] });

  await expect(callFor(second, "accept")).resolves.toContain(
    "Accepted 1 change"
  );
  await expect(readFile(path.join(project, "a"), "utf-8")).resolves.toBe("2\n");

  await second.close();
});

test("an agent hears what Purgatory says about a command that took too long", async ({
  world,
}) => {
  const client = await connect(world, "auto");

  const ran = await callFor(client, "run", {
    command: "curl -s https://blocked.example; sleep 60",
    timeout_seconds: 3,
  });

  expect(ran).toContain("Blocked blocked.example");
  expect(ran).toContain("[Stopped after 3 seconds.");

  await client.close();
});

test("the name of a folder is not taken for a sandbox", async ({ world }) => {
  const { project } = world;
  const evil = path.join(project, "evil");
  const forged = `{"id":"0","original":"","project":"${evil}/x","home":"","temp":""}`;
  const closed = path.join(project, `a\n${forged}\n`);
  await mkdir(evil);
  await mkdir(closed, { recursive: true });
  await chmod(closed, 0o000);
  const client = await connect(world, "auto");

  await expect(callFor(client, "run", { command: "ls" })).resolves.toContain(
    "fix"
  );
  await expect(readdir(evil)).resolves.toStrictEqual([]);

  await chmod(closed, 0o700);
  await client.close();
});

test("an agent works on files in the sandbox, and not on the user's", async ({
  world,
}) => {
  const { notes, project } = world;
  const client = await connect(world, "auto");

  const first = await callFor(client, "read", { path: notes });

  expect(first).toContain("original");
  expect(sandboxId(first)).not.toBe("");

  await callFor(client, "write", {
    content: "one\ntwo\nthree\nfour\n",
    path: "src/new.txt",
  });

  await Promise.all(
    ["one", "two", "three", "four"].map(
      async (word) =>
        await callFor(client, "edit", {
          new_text: word.toUpperCase(),
          old_text: word,
          path: "src/new.txt",
        })
    )
  );

  await callFor(client, "run", { command: `ln -s '${notes}' link` });

  await expect(
    callFor(client, "write", { content: "gone", path: "link" })
  ).resolves.toContain("couldn't write link");

  await expect(
    callFor(client, "read", { path: "src/new.txt" })
  ).resolves.toContain(String.raw`ONE\nTWO\nTHREE\nFOUR\n`);

  await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");

  await expect(
    readFile(path.join(project, "src/new.txt"), "utf-8")
  ).rejects.toThrow("ENOENT");

  await client.close();
});

test("an MCP server listens to its client while many commands run", async ({
  world,
}) => {
  const client = await connect(world, "auto");
  const created = await client.callTool({ arguments: {}, name: "create" });
  const sandbox = sandboxId(JSON.stringify(created.content));

  expect(sandbox).not.toBe("");

  const input = { command: "sleep 60", sandbox };
  const stop = new AbortController();

  const isRefused = async () => {
    const { isError } = await client.callTool(
      { arguments: input, name: "run" },
      { signal: stop.signal }
    );

    return isError === true;
  };

  const sleepers = Promise.allSettled(Array.from({ length: 64 }, isRefused));

  await expect(isRefused()).resolves.toBeTruthy();

  stop.abort();
  await sleepers;

  await expect
    .poll(
      async () => {
        const again = await client.callTool({
          arguments: { ...input, command: "echo free" },
          name: "run",
        });

        return again.content;
      },
      { timeout: 10_000 }
    )
    .toStrictEqual([{ text: "free\n", type: "text" }]);

  await client.close();
});

test("an agent that was started again goes on in its sandbox", async ({
  world,
}) => {
  const { purgatory } = world;

  const run = async (input: Record<string, string>, ...options: string[]) => {
    const client = await connect(world, "auto", ...options);

    const { content } = await client.callTool({
      arguments: input,
      name: "run",
    });

    await client.close();

    return JSON.stringify(content);
  };

  const own = await purgatory("create");
  const before = await run({ command: "echo changed > notes.txt" });
  const sandbox = sandboxId(before);

  const other = await run({ command: "cat notes.txt" }, "--allow", "npm");

  expect(other).toContain("original");
  expect(other).toContain(`Earlier sessions left ${sandbox}.`);
  expect(other).not.toContain(own.stdout.trim());

  await expect(run({ command: "cat notes.txt", sandbox })).resolves.toContain(
    "changed"
  );
});

test("neither a noisy daemon nor a broken log keeps an agent from its answer", async ({
  world,
}) => {
  const { logs, purgatory } = world;
  await mkdir(logs, { recursive: true });
  await chmod(logs, 0o500);
  const client = await connect(world, "auto");

  const daemon = `/usr/bin/perl -e 'use POSIX; $| = 1; if (!fork) { setsid; for (1..3000) { print "tick\\n"; select undef, undef, undef, 0.01 } }'`;

  const { content, isError } = await client.callTool({
    arguments: { command: `${daemon}; echo done`, timeout_seconds: 20 },
    name: "run",
  });

  const answer = JSON.stringify(content);

  expect(isError).not.toBeTruthy();
  expect(answer).toContain("done");
  expect(answer).not.toContain("Stopped after");

  await client.close();
  const list = await purgatory("list");

  expect(list.stdout).toMatch(/^[\da-f]{12} [^\n]*\n$/u);

  await chmod(logs, 0o700);
});

const callFor = async (
  client: Client,
  name: string,
  input: Record<string, boolean | number | string | string[]> = {}
) => JSON.stringify(await client.callTool({ arguments: input, name }));

const sandboxId = (answer: string) =>
  /Sandbox (?<id>\w+) is ready/u.exec(answer)?.groups?.id ?? "";

interface McpClient {
  command: (url: string) => string[];
  env: (url: string) => Record<string, string>;
  name: string;
  tool: (name: string) => { name: string; namespace?: string };
}

const CLIENTS: McpClient[] = [
  {
    command: () => [
      "-p",
      PROMPT,
      "--dangerously-skip-permissions",
      "--strict-mcp-config",
      "--mcp-config",
      JSON.stringify({
        mcpServers: { purgatory: { args: ["mcp"], command: PURGATORY } },
      }),
    ],
    env: (url) => ({
      ...claudeEnv(url),
      ENABLE_TOOL_SEARCH: "false",
    }),
    name: "claude",
    tool: (name) => ({ name: `mcp__purgatory__${name}` }),
  },
  {
    command: (url) => [
      "exec",
      "--skip-git-repo-check",
      ...codexModel(url),
      `--config=mcp_servers.purgatory={command='${PURGATORY}',args=['mcp'],default_tools_approval_mode='approve'}`,
      PROMPT,
    ],
    env: () => codexEnv,
    name: "codex",
    tool: (name) => ({ name, namespace: "mcp__purgatory" }),
  },
];

for (const agent of CLIENTS) {
  test.skipIf(!isInstalled(agent.name))(
    `${agent.name} works in a sandbox over MCP`,
    async ({ world }) => {
      const { env, purgatory, model, notes, run } = world;
      askFor(model, {
        arguments: { command: "echo changed > notes.txt" },
        ...agent.tool("run"),
      });

      Object.assign(env, agent.env(model.url));
      const ran = await run(agent.name, agent.command(model.url));

      expect(ran.stdout).toContain("done");
      await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");

      const diff = await purgatory("diff");

      expect(diff.stdout).toContain("-original\n+changed\n");
    }
  );
}

const SETTINGS = {
  claude: ".claude.json",
  codex: ".codex/config.toml",
  pi: ".pi/agent/mcp.json",
};

for (const [agent, settings] of Object.entries(SETTINGS)) {
  test.skipIf(!isInstalled(agent))(
    `one command connects ${agent}, and another disconnects it`,
    async ({ world }) => {
      const { env, purgatory } = world;

      const read = async () =>
        await readFile(path.join(env.HOME ?? "", settings), "utf-8");

      const first = await purgatory("mcp", "add", agent, "--allow", "npm");

      expect(first).toMatchObject({ status: 0, stdout: "" });
      await expect(read()).resolves.toContain("npm");

      await purgatory("mcp", "add", agent, "--allow", "github");

      await expect(read()).resolves.toContain("github");
      await expect(read()).resolves.not.toContain("npm");

      const removed = await purgatory("mcp", "remove", agent);

      expect(removed.stderr).toContain("no longer uses Purgatory");
      await expect(read()).resolves.not.toContain("github");

      const again = await purgatory("mcp", "remove", agent);

      expect(again).toMatchObject({ status: 0 });
      expect(again.stderr).toContain("didn't use Purgatory");
    }
  );
}
