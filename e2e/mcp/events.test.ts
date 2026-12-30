import { mkdir, readFile, rename, symlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type {
  JSONRPCMessage,
  JSONRPCRequest,
} from "@modelcontextprotocol/client";
import { expect } from "vite-plus/test";

import { test } from "../world.ts";
import type { World } from "../world.ts";
import { callFor, connect, sandboxId, transport } from "./client.ts";

const inbox = <T>() => {
  const messages: T[] = [];
  let signal = Promise.withResolvers<null>();

  const push = (message: T) => {
    messages.push(message);
    signal.resolve(null);
    signal = Promise.withResolvers<null>();
  };

  const waitFor = async <V>(select: () => V | undefined): Promise<V> => {
    const value = select();

    if (value !== undefined) {
      return value;
    }

    await signal.promise;

    return await waitFor(select);
  };

  return { messages, push, waitFor };
};

const resource = (sandbox: string, name: string) =>
  `purgatory://sandbox/${sandbox}/${name}`;

for (const mode of ["auto", "legacy"] as const) {
  test(`progress and resource notifications with the SDK (${mode})`, async ({
    world,
    onTestFinished,
  }) => {
    const agent = await connect(world, mode, "--log", "--no-log-output");
    onTestFinished(async () => {
      await agent.close();
    });
    const listed = inbox<string>();
    const updated = inbox<string>();
    const progress: number[] = [];
    agent.setNotificationHandler("notifications/resources/list_changed", () => {
      listed.push("changed");
    });
    agent.setNotificationHandler(
      "notifications/resources/updated",
      ({ params }) => {
        updated.push(params.uri);
      }
    );

    const inventory =
      mode === "auto"
        ? await agent.listen({ resourcesListChanged: true })
        : undefined;

    const ran = await agent.callTool(
      { arguments: { command: "echo secret-output" }, name: "run" },
      {
        onprogress: (step) => {
          progress.push(step.progress);
        },
      }
    );

    const id = sandboxId(JSON.stringify(ran.content));
    const uris = ["state", "diff", "logs"].map((name) => resource(id, name));

    expect(id).not.toBe("");
    expect(progress).toStrictEqual([1, 2]);
    await expect(listed.waitFor(() => listed.messages[0])).resolves.toBe(
      "changed"
    );

    const { resources } = await agent.listResources();

    expect(resources.map(({ uri }) => uri)).toStrictEqual(uris);

    const changes =
      mode === "auto"
        ? await agent.listen({ resourceSubscriptions: uris })
        : undefined;

    if (mode === "legacy") {
      await Promise.all(
        uris.map(async (uri) => await agent.subscribeResource({ uri }))
      );
    }

    await callFor(agent, "diff");
    await callFor(agent, "write", {
      content: "not-in-the-log",
      path: "notes.txt",
    });
    await callFor(agent, "run", { command: "true" });

    await Promise.all(
      uris.map(
        async (uri) =>
          await updated.waitFor(() =>
            updated.messages.find((item) => item === uri)
          )
      )
    );

    expect(new Set(updated.messages)).toStrictEqual(new Set(uris));

    const read = async (name: string) => {
      const { contents } = await agent.readResource({
        uri: resource(id, name),
      });

      const [content] = contents;

      return content && "text" in content ? content.text : "";
    };

    await expect(read("diff")).resolves.toContain("not-in-the-log");
    await expect(read("state")).resolves.toContain('"running":false');

    const log = await read("logs");

    expect(log).toContain('"event":"file_changed"');
    expect(log).not.toContain("not-in-the-log");
    expect(log).not.toContain('"event":"output"');
    await expect(callFor(agent, "accept")).resolves.toContain('"isError":true');
    await expect(readFile(world.notes, "utf-8")).resolves.toBe("original\n");

    if (mode === "legacy") {
      await Promise.all(
        uris.map(async (uri) => await agent.unsubscribeResource({ uri }))
      );
    }

    await changes?.close();
    await callFor(agent, "discard");

    await expect(listed.waitFor(() => listed.messages[1])).resolves.toBe(
      "changed"
    );
    await expect(agent.listResources()).resolves.toMatchObject({
      resources: [],
    });
    await expect(read("diff")).rejects.toThrow(/resource/iu);

    await inventory?.close();
  });
}

const protocol = "io.modelcontextprotocol/protocolVersion";
const subscription = "io.modelcontextprotocol/subscriptionId";
const extension = "io.modelcontextprotocol/events";

const meta = {
  [protocol]: "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {
    extensions: { [extension]: {} },
  },
};

const observe = async (world: World, ...options: string[]) => {
  const stream = transport(world, ...options);
  const { messages, push, waitFor } = inbox<JSONRPCMessage>();
  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- The SDK transport exposes a callback property only.
  stream.onmessage = push;

  await stream.start();

  const request = async (
    id: number,
    method: string,
    params: JSONRPCRequest["params"] = {}
  ) => {
    await stream.send({
      id,
      method,
      jsonrpc: "2.0",
      params: { _meta: meta, ...params },
    });
  };

  const cancel = async (requestId: number) => {
    await stream.send({
      jsonrpc: "2.0",
      method: "notifications/cancelled",
      params: { requestId },
    });
  };

  const received = (id: number) =>
    messages.find((message) => "id" in message && message.id === id);

  const events = (id: number, kind = "event") =>
    messages.flatMap((message) =>
      "method" in message &&
      message.method === `notifications/events/${kind}` &&
      message.params?._meta?.[subscription] === id
        ? [message.params]
        : []
    );

  return {
    cancel,
    events,
    messages,
    received,
    request,
    close: async () => {
      await stream.close();
    },
    event: async (id: number, kind = "event", index = 0) =>
      await waitFor(() => events(id, kind)[index]),
    response: async (id: number) => await waitFor(() => received(id)),
  };
};

test("a message over 16 MiB is refused without losing the next request", async ({
  world,
  onTestFinished,
}) => {
  const { close, messages, received, request, response } = await observe(world);
  onTestFinished(close);
  await request(1, "tools/list", { padding: "x".repeat(16 * 1024 * 1024) });
  await request(2, "resources/list");

  await expect(response(2)).resolves.toMatchObject({
    result: { resources: [] },
  });
  expect(received(1)).toBeUndefined();
  expect(messages[0]).toMatchObject({
    error: { code: -32_600, message: "Message too long." },
  });
});

test("push and poll share history, even for external decisions with logging off", async ({
  world,
  onTestFinished,
}) => {
  const {
    cancel,
    close,
    event,
    events,
    messages,
    received,
    request,
    response,
  } = await observe(world, "--no-log");

  onTestFinished(close);
  await request(1, "server/discover");
  await request(2, "events/list");

  await expect(response(1)).resolves.toMatchObject({
    result: { capabilities: { extensions: { [extension]: {} } } },
  });
  await expect(response(2)).resolves.toMatchObject({
    result: {
      events: [
        { delivery: ["push", "poll"], name: "sandbox.created" },
        { name: "sandbox.accepted" },
        { name: "sandbox.discarded" },
        { name: "sandbox.changes_detected" },
        { name: "sandbox.policy_denied" },
        { name: "sandbox.process_exited" },
      ],
    },
  });

  await request(3, "events/stream", {
    heartbeatMs: 1000,
    name: "sandbox.created",
  });
  await request(4, "events/stream", { name: "sandbox.process_exited" });
  await request(5, "events/stream", { name: "sandbox.changes_detected" });
  await request(6, "events/stream", { name: "sandbox.discarded" });

  await event(6, "active");

  await request(7, "tools/call", {
    arguments: { command: "echo private > notes.txt; exit 7" },
    name: "run",
  });

  const created = await event(3);

  const id = sandboxId(JSON.stringify(await response(7)));

  expect(created).toMatchObject({ data: { sandbox: id } });
  await expect(event(4)).resolves.toMatchObject({
    data: { sandbox: id, status: 7 },
  });
  await expect(event(5)).resolves.toMatchObject({ data: { sandbox: id } });

  await request(8, "events/poll", {
    cursor: events(3, "active")[0]?.cursor,
    name: "sandbox.created",
  });

  await expect(response(8)).resolves.toMatchObject({
    result: {
      events: [{ eventId: events(3)[0]?.eventId }],
      hasMore: false,
      truncated: false,
    },
  });
  await expect(event(3, "heartbeat")).resolves.toHaveProperty("cursor");

  await cancel(3);
  await request(9, "tools/call", { name: "create" });
  await response(9);
  await writeFile(
    path.join(world.env.HOME ?? "", ".purgatory", id, "project", "external"),
    "private"
  );

  await expect(event(5, "event", 1)).resolves.toMatchObject({
    data: { sandbox: id },
  });

  const discarded = await world.purgatory("discard", id);

  expect(discarded.status).toBe(0);
  await expect(event(6)).resolves.toMatchObject({ data: { sandbox: id } });
  expect(events(3)).toHaveLength(1);
  expect(received(3)).toBeUndefined();
  expect(JSON.stringify(messages)).not.toContain("private >");
  await expect(readFile(path.join(world.logs, `${id}.jsonl`))).rejects.toThrow(
    "ENOENT"
  );
});

test("MCP logging is opt-in and local to a modern request, including policy denials", async ({
  world,
  onTestFinished,
}) => {
  const { close, event, messages, request, response } = await observe(
    world,
    "--no-log"
  );

  onTestFinished(close);
  await request(1, "events/stream", { name: "sandbox.policy_denied" });
  await event(1, "active");
  await request(2, "tools/call", {
    _meta: { ...meta, "io.modelcontextprotocol/logLevel": "info" },
    arguments: { command: "curl -s https://blocked.example; exit 7" },
    name: "run",
  });
  const result = JSON.stringify(await response(2));
  const sandbox = sandboxId(result);

  expect(result).toContain("Blocked blocked.example");

  const denial = await event(1);

  expect(denial?.data).toStrictEqual({ sandbox });

  await request(3, "tools/call", {
    name: "run",
    arguments: { command: "echo private" },
  });
  await response(3);

  const logs = messages.flatMap((message) =>
    "method" in message && message.method === "notifications/message"
      ? [message.params]
      : []
  );

  expect(logs).toMatchObject([
    { data: "Creating sandbox", level: "info" },
    { level: "info" },
    { level: "error" },
  ]);
  expect(JSON.stringify([denial, logs])).not.toMatch(
    /blocked\.example|private|curl/u
  );
});

test("legacy logging respects the requested severity until it changes", async ({
  world,
  onTestFinished,
}) => {
  const client = await connect(world, "legacy", "--no-log");

  onTestFinished(async () => {
    await client.close();
  });
  const levels: string[] = [];
  client.setNotificationHandler("notifications/message", ({ params }) => {
    levels.push(params.level);
  });

  const setLevel = async (level: "info" | "error") =>
    // oxlint-disable-next-line typescript/no-deprecated -- This test exercises the pre-2026 logging protocol.
    await client.setLoggingLevel(level);

  await setLevel("error");
  await callFor(client, "run", { command: "exit 1" });

  expect(levels).toStrictEqual(["error"]);

  await setLevel("info");
  await callFor(client, "diff");

  expect(levels).toStrictEqual(["error", "info"]);
});

test("a writer sees only agent sandboxes while a reader follows this project's CLI decisions", async ({
  world,
  onTestFinished,
}) => {
  const writer = await observe(world);
  const reader = await observe(world, "--read-only");

  onTestFinished(writer.close);
  onTestFinished(reader.close);

  const peers = [writer, reader];
  await Promise.all(
    peers.map(async (peer) => {
      await peer.request(1, "events/stream", { name: "sandbox.created" });
      await peer.event(1, "active");
    })
  );

  const made = await world.purgatory("create", "--json");

  const id =
    /"id":"(?<sandbox>[a-f0-9]{12})"/u.exec(made.stdout)?.groups?.sandbox ?? "";

  expect(id).not.toBe("");
  await expect(reader.event(1)).resolves.toMatchObject({
    data: { sandbox: id },
  });

  await writer.request(2, "resources/list");

  await expect(writer.response(2)).resolves.toMatchObject({
    result: { resources: [] },
  });
  expect(writer.events(1)).toStrictEqual([]);

  const uri = resource(id, "state");

  await Promise.all(
    peers.map(async (peer) => {
      await peer.request(3, "resources/read", { uri });
    })
  );

  await expect(writer.response(3)).resolves.toHaveProperty("error");
  await expect(reader.response(3)).resolves.toMatchObject({
    result: { contents: [{ uri }] },
  });

  await reader.request(4, "events/stream", {
    arguments: { sandbox: id },
    name: "sandbox.accepted",
  });
  await reader.event(4, "active");

  const run = await world.purgatory(
    "exec",
    id,
    "--",
    "sh",
    "-c",
    "echo one > a; echo two > b"
  );

  expect(run.status).toBe(0);

  const accepted = await world.purgatory("accept", id, "a");

  expect(accepted.status).toBe(0);
  await expect(reader.event(4)).resolves.toMatchObject({
    data: { sandbox: id, stays: true },
  });
  await expect(readFile(path.join(world.project, "a"), "utf-8")).resolves.toBe(
    "one\n"
  );
  await expect(readFile(path.join(world.project, "b"))).rejects.toThrow(
    "ENOENT"
  );
});

test("a project link cannot silently redirect a live MCP connection", async ({
  world,
  onTestFinished,
}) => {
  const root = path.dirname(world.project);
  const selected = path.join(root, "selected");
  const next = path.join(root, "next");
  await mkdir(next);
  await symlink(world.project, selected);
  const client = await connect(world, "auto", "--project", selected);

  onTestFinished(async () => {
    await client.close();
  });
  const inventory = inbox<string>();
  client.setNotificationHandler("notifications/tools/list_changed", () => {
    inventory.push("changed");
  });
  const subscriptionHandle = await client.listen({ toolsListChanged: true });
  const before = await client.listTools();

  expect(before.tools).toHaveLength(9);

  await rename(selected, path.join(root, "previous"));
  await symlink(next, selected);

  await expect(callFor(client, "create")).resolves.toContain("Reconnect");

  await inventory.waitFor(() => inventory.messages[0]);

  await expect(client.listTools()).resolves.toMatchObject({ tools: [] });

  const list = await world.purgatory("list");

  expect(list.stdout).not.toContain(next);

  await subscriptionHandle.close();
});

test("a new resource subscription cannot conceal a gap in a resumed file stream", async ({
  world,
  onTestFinished,
}) => {
  const { request, response, event, close, cancel } = await observe(world);
  onTestFinished(close);
  await request(1, "tools/call", { name: "create" });
  const sandbox = sandboxId(JSON.stringify(await response(1)));
  const changes = { name: "sandbox.changes_detected", arguments: { sandbox } };
  await request(2, "events/stream", changes);
  const active = await event(2, "active");

  expect(active).toMatchObject({ truncated: false });

  await cancel(2);
  await request(3, "tools/call", {
    name: "write",
    arguments: { path: "notes.txt", content: "after cancellation" },
  });
  await response(3);
  await request(6, "subscriptions/listen", {
    notifications: { resourceSubscriptions: [resource(sandbox, "diff")] },
  });
  await request(4, "events/stream", { ...changes, cursor: active?.cursor });

  await expect(event(4, "active")).resolves.toMatchObject({ truncated: true });

  await request(5, "tools/call", {
    name: "write",
    arguments: { path: "notes.txt", content: "after activation" },
  });

  const changed = await event(4);

  expect(changed).toMatchObject({ data: { sandbox } });

  const next = { ...changes, cursor: changed?.cursor };
  await request(7, "events/poll", next);

  await expect(response(7)).resolves.toMatchObject({
    result: { events: [], truncated: false },
  });

  await request(8, "events/stream", { name: "sandbox.discarded" });
  await event(8, "active");
  await request(9, "tools/call", { name: "discard" });
  await event(8);
  await cancel(4);
  await request(10, "events/poll", next);

  await expect(response(10)).resolves.toMatchObject({
    result: { events: [], truncated: false },
  });
});
