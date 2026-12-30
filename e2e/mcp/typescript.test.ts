import { readFile } from "node:fs/promises";

import { expect, expectTypeOf, vi } from "vite-plus/test";

import {
  connectPurgatoryMcp,
  resourceUri,
} from "../../packages/purgatory/src/mcp.ts";
import type { McpTools } from "../../packages/purgatory/src/mcp.ts";
import { PURGATORY } from "../build-purgatory.ts";
import { test } from "../world.ts";

const one = async <T>(stream: AsyncIterable<T>) => {
  const iterator = stream[Symbol.asyncIterator]();

  try {
    const first = await iterator.next();

    if (first.done === true) {
      throw new Error("The subscription ended before the event.");
    }

    return first.value;
  } finally {
    await iterator.return?.();
  }
};

test("the optional MCP client receives push and poll, reads resources and reviews before accept", async ({
  world,
}) => {
  const options = { project: world.project, purgatory: PURGATORY };
  vi.stubEnv("NODE_PATH", "/explicit/node/path");

  await using writer = await connectPurgatoryMcp({
    ...options,
    env: { EXACT: "deliberate", NODE_PATH: process.env.NODE_PATH },
    keys: [{ hosts: ["a.example"], name: "MY_KEY", value: "secret" }],
    log: true,
    logOutput: false,
  });

  await using reader = await connectPurgatoryMcp({
    ...options,
    readOnly: true,
  });

  expectTypeOf<Parameters<typeof reader.call>[0]>().toEqualTypeOf<
    "diff" | "logs" | "read"
  >();
  expectTypeOf<Parameters<typeof writer.call>[0]>().toEqualTypeOf<
    Exclude<keyof McpTools, "setup_vm" | "start_vm" | "stop_vm">
  >();

  const push = await reader.subscribe("sandbox.created", { delivery: "push" });
  const poll = await reader.subscribe("sandbox.created", { delivery: "poll" });
  const progress: string[] = [];

  const created = await writer.call(
    "create",
    {},
    {
      onprogress: (step) => {
        progress.push(step.message ?? "");
      },
    }
  );

  expect(created.isError).toBeFalsy();
  expect(progress).toStrictEqual(["Creating sandbox"]);

  const event = await one(push);
  const { sandbox } = event.data;

  expectTypeOf(sandbox).toEqualTypeOf<string>();

  await expect(one(poll)).resolves.toMatchObject({
    data: { sandbox },
    eventId: event.eventId,
  });
  await expect(reader.state(sandbox)).resolves.toStrictEqual({
    sandbox,
    logging: true,
    running: false,
  });
  expect(resourceUri(sandbox, "state")).toBe(
    `purgatory://sandbox/${sandbox}/state`
  );
  expect(() => resourceUri("../user", "logs")).toThrow("full sandbox id");

  const done = await reader.subscribe("sandbox.process_exited", { sandbox });

  const command = await writer.call("run", {
    sandbox,
    command: 'echo "$EXACT $NODE_PATH $MY_KEY"; exit 3',
  });

  expect(command.isError).toBeTruthy();
  expect(JSON.stringify(command.content)).toContain(
    "deliberate /explicit/node/path purgatory"
  );

  const ended = await one(done);

  expectTypeOf(ended.data.status).toEqualTypeOf<number>();

  expect(ended.data).toStrictEqual({ sandbox, status: 3 });

  await writer.call("write", { sandbox, content: "old", path: "notes.txt" });
  await writer.call("edit", {
    sandbox,
    path: "notes.txt",
    old_text: "old",
    new_text: "new",
  });

  await expect(writer.preview(sandbox)).resolves.toContain("+new");
  await expect(writer.call("accept", { sandbox })).resolves.toMatchObject({
    isError: true,
  });
  await expect(readFile(world.notes, "utf-8")).resolves.toBe("original\n");

  const saved = await reader.logs(sandbox);

  expect(saved.map((item) => item.event)).toStrictEqual([
    "created",
    "started",
    "ended",
    "file_changed",
    "file_changed",
  ]);
  expect(saved.filter((item) => item.event === "file_changed")).toMatchObject([
    { edited: false, path: "notes.txt" },
    { edited: true, path: "notes.txt" },
  ]);

  const taken = await reader.subscribe("sandbox.accepted", { sandbox });
  await writer.call("diff", { sandbox });

  await expect(writer.call("accept", { sandbox })).resolves.toMatchObject({
    isError: false,
  });
  await expect(one(taken)).resolves.toMatchObject({
    data: { sandbox, stays: false },
  });
  await expect(readFile(world.notes, "utf-8")).resolves.toBe("new");
});
