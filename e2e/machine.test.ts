import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

import { expect } from "vite-plus/test";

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

    expect(ran.stdout).toBe("Linux\n1000\n");
    expect(ran.stderr).toContain("said\n");
    expect(ran.status).toBe(7);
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
