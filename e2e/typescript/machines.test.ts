import { readFile } from "node:fs/promises";
import path from "node:path";

import { expect, expectTypeOf } from "vite-plus/test";

import {
  createSandbox,
  listSandboxes,
  planMachines,
  setUpMachines,
} from "../../packages/purgatory/src/index.ts";
import type {
  MachineAgent,
  MachinePlan,
} from "../../packages/purgatory/src/index.ts";
import { connectPurgatoryMcp } from "../../packages/purgatory/src/mcp.ts";
import { PURGATORY } from "../build-purgatory.ts";
import { cloneParts, hasMachines } from "../machine/parts.ts";
import { test } from "../world.ts";

const canHaveMachines =
  process.platform === "darwin" && process.arch === "arm64";

test.skipIf(!canHaveMachines)(
  "an app reads what machines need, and gets only what the user agreed to",
  async ({ world: { project } }) => {
    const options = { project, purgatory: PURGATORY };

    await expect(createSandbox({ ...options, vm: true })).rejects.toMatchObject(
      { code: "vm_not_ready" }
    );

    const plan = await planMachines(options);

    expect(plan).toMatchObject({ agents: [], isDone: false, isReady: false });
    expect(plan.downloads.map(({ name }) => name)).toContain("Node.js");
    expect(plan.roomBytes).toBeGreaterThan(plan.downloadBytes);

    const other: MachinePlan = { ...plan, digest: "0123456789abcdef" };

    await expect(setUpMachines(other, options)).rejects.toMatchObject({
      code: "not_agreed",
    });
    await expect(
      setUpMachines(plan, { ...options, signal: AbortSignal.abort("no") })
    ).rejects.toBe("no");
    await expect(planMachines(options)).resolves.toStrictEqual(plan);
  }
);

test.skipIf(!hasMachines)(
  "an app runs commands in a machine",
  async ({ world: { logs, project } }) => {
    await cloneParts(path.dirname(logs));
    const options = { project, purgatory: PURGATORY };
    const plan = await planMachines(options);

    expect(plan).toMatchObject({ downloads: [], isDone: true, isReady: true });

    await setUpMachines(plan, options);
    await using sandbox = await createSandbox({ ...options, vm: true });

    await expect(
      sandbox.run("uname; echo made > a.txt")
    ).resolves.toStrictEqual({ exitCode: 0, stderr: "", stdout: "Linux\n" });

    const { changes } = await sandbox.changes();

    expect(changes.map((change) => change.path)).toStrictEqual(["a.txt"]);
  }
);

test.skipIf(!hasMachines)(
  "an app runs several commands at once in a machine that stays on",
  async ({ world: { logs, project } }) => {
    await cloneParts(path.dirname(logs));

    await using sandbox = await createSandbox({
      project,
      env: { GREETING: "hello" },
      purgatory: PURGATORY,
      vm: true,
    });

    const found = { id: sandbox.id, path: sandbox.path, project };

    await expect(
      listSandboxes({ purgatory: PURGATORY })
    ).resolves.toStrictEqual([{ ...found, machine: "off" }]);

    await sandbox.startMachine({ listen: [38_418] });

    await expect(
      listSandboxes({ purgatory: PURGATORY })
    ).resolves.toStrictEqual([{ ...found, machine: "on" }]);

    const wait =
      'echo $GREETING > "$0"; until [ -e "$1" ]; do sleep 0.1; done; cat "$1"';

    const both = await Promise.all([
      sandbox.run(["sh", "-c", wait, "one", "two"]),
      sandbox.run(["sh", "-c", wait, "two", "one"]),
    ]);

    expect(both.map(({ stdout }) => stdout)).toStrictEqual([
      "hello\n",
      "hello\n",
    ]);

    const more = await sandbox.run("true", { allow: ["npm"] });

    expect(more.exitCode).toBe(125);
    expect(more.stderr).toContain("code: still_running");

    const early = await sandbox.changes();

    await expect(sandbox.accept(early)).rejects.toMatchObject({
      code: "still_running",
    });

    await sandbox.stopMachine();
    await sandbox.accept(await sandbox.changes());

    await expect(readFile(path.join(project, "one"), "utf-8")).resolves.toBe(
      "hello\n"
    );
  }
);

test.skipIf(!hasMachines)(
  "a sandbox can be discarded while its machine is on",
  async ({ world: { logs, project } }) => {
    await cloneParts(path.dirname(logs));
    const options = { project, purgatory: PURGATORY };
    const sandbox = await createSandbox({ ...options, vm: true });
    await sandbox.startMachine();
    await sandbox.discard();

    await expect(listSandboxes(options)).resolves.toStrictEqual([]);
  }
);

test.skipIf(!canHaveMachines)(
  "only a client with machines can set them up",
  async ({ world: { project } }) => {
    const options = { project, purgatory: PURGATORY };

    await using server = await connectPurgatoryMcp({ ...options, vm: true });
    await using other = await connectPurgatoryMcp(options);

    expectTypeOf<"setup_vm">().toExtend<Parameters<typeof server.call>[0]>();
    expectTypeOf<"setup_vm">().not.toExtend<Parameters<typeof other.call>[0]>();
    expectTypeOf<"cursor">().not.toExtend<MachineAgent>();

    const { content } = await server.call("setup_vm", { agents: [] });

    expect(JSON.stringify(content)).toContain("agreed_digest");
  }
);
