import { mkdtemp, readFile } from "node:fs/promises";
import path from "node:path";

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { getOrThrow } from "@earendil-works/pi-durable/env";
import { registerEnvConformance } from "@earendil-works/pi-durable/testing";
import { localDaemon } from "@earendil-works/pi-env";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { createSandbox } from "../../packages/purgatory/src/index.ts";
import { purgatoryEnv } from "../../packages/purgatory/src/pi-durable.ts";
import { PURGATORY } from "../build-purgatory.ts";
import { cloneParts, hasMachines } from "../machine/parts.ts";
import { makeTemp, removeTemp, test } from "../world.ts";

vi.mock(import("@earendil-works/pi-env"), { spy: true });

const kinds = [
  { name: "in one home folder", skips: false, vm: false },
  { name: "in virtual machines", skips: !hasMachines, vm: true },
];

describe.for(kinds)("$name", ({ skips, vm }) => {
  let home = "";

  beforeAll(async () => {
    home = await makeTemp();
    vi.stubEnv("HOME", home);

    if (vm && !skips) {
      await cloneParts(path.join(home, ".purgatory"));
    }
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await removeTemp(home);
  });

  registerEnvConformance(
    { describe, expect, it: it.skipIf(skips).concurrent },
    "Pi Durable",
    async (use) => {
      const project = await mkdtemp(path.join(home, "project-"));

      const { close, env } = await purgatoryEnv({
        purgatory: PURGATORY,
        project,
        vm,
      });

      try {
        await use(env);
      } finally {
        await close();
      }
    }
  );
});

test("without Pi's daemon there is no new sandbox", async ({ world }) => {
  const { purgatory, project } = world;

  // oxlint-disable-next-line landmines/no-test-doubles -- Pi's package always has a daemon for the systems of the tests.
  vi.mocked(localDaemon).mockImplementationOnce(() => {
    throw new Error("no daemon");
  });

  await expect(purgatoryEnv({ purgatory: PURGATORY, project })).rejects.toThrow(
    "no daemon"
  );

  const list = await purgatory("list");

  expect(list.stdout).toBe("");
});

test("Pi Durable's tools stay in the sandbox", async ({ world }) => {
  const { configure, purgatory, notes, project } = world;
  await configure("Config { log_output: true }");

  const options = {
    env: { GREETING: "hi", HOME: "/elsewhere" },
    purgatory: PURGATORY,
    project,
  };

  const { id, path: copy } = await createSandbox(options);
  const first = await purgatoryEnv({ ...options, sandbox: id });

  expect(
    getOrThrow(await first.env.readTextFile("notes.txt", BACKGROUND_CONTEXT))
  ).toBe("original\n");

  getOrThrow(
    await first.env.writeFile("notes.txt", "changed\n", BACKGROUND_CONTEXT)
  );

  const denied = await Promise.all([
    first.env.readTextFile(notes, BACKGROUND_CONTEXT),
    first.env.writeFile(notes, "changed\n", BACKGROUND_CONTEXT),
  ]);

  expect(denied.map((result) => result.ok)).toStrictEqual([false, false]);

  await first.close();

  const second = await purgatoryEnv({ ...options, sandbox: first.sandbox.id });
  let output = "";
  getOrThrow(
    await second.env.exec(
      'echo "$GREETING $HOME"; cat notes.txt',
      {
        onOutput: (text) => {
          output += text;
        },
      },
      BACKGROUND_CONTEXT
    )
  );
  await second.close();

  expect(output).toBe(`hi ${path.join(copy, "../home")}\nchanged\n`);
  await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");

  const { changes } = await second.sandbox.changes();

  expect(changes[0]?.patch).toContain("-original\n+changed\n");

  const log = await purgatory("logs", "--json");

  expect(log.stdout).toContain('"started"');
  expect(log.stdout).not.toContain("original\\n");
});

test.skipIf(!hasMachines)(
  "Pi Durable's tools run in a virtual machine",
  async ({ world: { logs, notes, project, purgatory } }) => {
    await cloneParts(path.dirname(logs));
    const options = { project, purgatory: PURGATORY, vm: true };
    const first = await purgatoryEnv(options);

    getOrThrow(
      await first.env.writeFile("notes.txt", "changed\n", BACKGROUND_CONTEXT)
    );

    const shown = await first.sandbox.run("cat notes.txt");

    expect(shown.stdout).toBe("changed\n");

    await first.close();

    const { env, close, sandbox } = await purgatoryEnv({
      ...options,
      sandbox: first.sandbox.id,
    });

    let output = "";
    getOrThrow(
      await env.exec(
        "uname; cat notes.txt",
        {
          onOutput: (text) => {
            output += text;
          },
        },
        BACKGROUND_CONTEXT
      )
    );

    const denied = await env.readTextFile(notes, BACKGROUND_CONTEXT);
    const beside = await purgatoryEnv({ ...options, sandbox: sandbox.id });
    await close();
    await close();
    const goesOn = await sandbox.run("cat notes.txt");
    await beside.close();

    await sandbox.startMachine();
    const guest = await purgatoryEnv({ ...options, sandbox: sandbox.id });
    await guest.close();
    const listed = await purgatory("list", "--json");
    await sandbox.stopMachine();

    expect(goesOn.stdout).toBe("changed\n");
    expect(listed.stdout).toContain('"vm":"on"');

    expect(output).toBe("Linux\nchanged\n");
    expect(denied.ok).toBeFalsy();

    await sandbox.accept(await sandbox.changes());

    await expect(readFile(notes, "utf-8")).resolves.toBe("changed\n");
  }
);
