import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import { expect } from "vite-plus/test";

import { callFor, connect } from "./mcp/client.ts";
import { test } from "./world.ts";

const { PURGATORY_TESTED_VM = path.join(homedir(), ".purgatory/vm") } =
  process.env;

const hasMachines =
  process.platform === "darwin" &&
  existsSync(path.join(PURGATORY_TESTED_VM, "debian-13-1.raw"));

const cloneParts = async (purgatory: string) => {
  await mkdir(purgatory, { mode: 0o700, recursive: true });

  execFileSync("/bin/cp", [
    "-c",
    "-R",
    PURGATORY_TESTED_VM,
    path.join(purgatory, "vm"),
  ]);
};

test.skipIf(!hasMachines)(
  "a command runs in a Linux of its own, on the copy of the project",
  async ({ world }) => {
    await cloneParts(path.dirname(world.logs));

    const ran = await world.purgatory(
      "run",
      "--vm",
      "sh",
      "-c",
      "uname; id -u; echo changed > notes.txt; echo kept > $TMPDIR/kept; echo said >&2; exit 7"
    );

    expect(ran.stderr).toContain("said\n");
    expect(ran).toMatchObject({ status: 7, stdout: "Linux\n1000\n" });
    await expect(readFile(world.notes, "utf-8")).resolves.toBe("original\n");

    const id = /Sandbox (?<id>\w+)/u.exec(ran.stderr)?.groups?.id ?? "";

    const again = await world.purgatory(
      "exec",
      id,
      "sh",
      "-c",
      "cat $TMPDIR/kept"
    );

    expect(again.stdout).toBe("kept\n");

    const accepted = await world.purgatory("accept", id);

    expect(accepted.status).toBe(0);
    await expect(readFile(world.notes, "utf-8")).resolves.toBe("changed\n");
  }
);

test.skipIf(!hasMachines)(
  "a machine reaches only what the command allows",
  async ({ world }) => {
    await cloneParts(path.dirname(world.logs));

    const { host, port } = new URL(world.model.url);
    const call = `curl -s -m 5 -o /dev/null http://${host}; echo $?; curl -s -m 5 --noproxy '*' http://1.1.1.1; echo $?`;

    const open = await world.purgatory(
      "run",
      "--vm",
      "--allow",
      `localhost:${port}`,
      "sh",
      "-c",
      call
    );

    expect(open.stdout).toBe("0\n7\n");

    const closed = await world.purgatory("run", "--vm", "sh", "-c", call);

    expect(closed.stdout).toBe("7\n7\n");
  }
);

const canHaveMachines =
  process.platform === "darwin" && process.arch === "arm64";

test.skipIf(!canHaveMachines)(
  "nothing is downloaded for machines before the user agrees",
  async ({ world, onTestFinished }) => {
    const refused = await world.purgatory("run", "--vm", "true");

    expect(refused.status).toBe(125);
    expect(refused.stderr).toContain("code: vm_not_ready");

    const planned = await world.purgatory("vm", "setup", "--plan", "--json");

    expect(planned.stdout).toContain('"is_ready":false');
    expect(planned.stdout).toContain("https://nodejs.org/");

    const digest = /"digest":"(?<digest>[0-9a-f]{16})"/u.exec(planned.stdout)
      ?.groups?.digest;

    expect(digest).toBeDefined();

    const unasked = await world.purgatory("vm", "setup");

    expect(unasked.status).toBe(125);
    expect(unasked.stderr).toContain("code: not_agreed");

    const other = await world.purgatory(
      "vm",
      "setup",
      "--yes",
      "--digest",
      "0123456789abcdef"
    );

    expect(other.stderr).toContain("the plan is another one by now");

    const agent = await connect(world, "auto", "--vm");
    onTestFinished(async () => {
      await agent.close();
    });

    const run = await callFor(agent, "run", { command: "true" });

    expect(run).toContain("setup_vm");

    const plan = await callFor(agent, "setup_vm");

    expect(plan).toContain(`call setup_vm again with agreed_digest ${digest}`);

    const wrong = await callFor(agent, "setup_vm", {
      agreed_digest: "0123456789abcdef",
    });

    expect(wrong).toContain("not_agreed");
    expect(existsSync(path.join(path.dirname(world.logs), "vm"))).toBeFalsy();
  }
);
