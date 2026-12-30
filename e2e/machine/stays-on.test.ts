import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { expect, vi } from "vite-plus/test";

import { PURGATORY } from "../build-purgatory.ts";
import { callFor, connect, sandboxId } from "../mcp/client.ts";
import { test as base } from "../world.ts";
import type { World } from "../world.ts";
import { cloneParts, hasMachines } from "./parts.ts";

const start = async (world: World, ...options: string[]) => {
  await cloneParts(path.dirname(world.logs));

  const { stdout } = await world.purgatory("vm", "start", "--json", ...options);

  return /"id":"(?<id>\w+)"/u.exec(stdout)?.groups?.id ?? "";
};

const waitFor = (own: string, other: string) => ({
  command: `echo $WHO > ${own}; until [ -e ${other} ]; do sleep 0.1; done; cat ${other}`,
});

const test = base.extend<{ machine: { id: string; world: World } }>({
  machine: async ({ world }, use) => {
    const id = await start(world, "--listen", "38417");

    try {
      await use({ id, world });
    } finally {
      await world.purgatory("vm", "stop", id);
    }
  },
});

test.skipIf(!hasMachines)(
  "several commands run at once in a machine that stays on",
  async ({ machine: { id, world } }) => {
    const wait =
      "touch $TMPDIR/$0; until [ -e $TMPDIR/$1 ]; do sleep 0.1; done; echo $0";

    const [one, two] = await Promise.all([
      world.purgatory("exec", id, "sh", "-c", `${wait}; exit 3`, "one", "two"),
      world.purgatory("exec", id, "sh", "-c", wait, "two", "one"),
    ]);

    expect(one).toMatchObject({ status: 3, stdout: "one\n" });
    expect(two).toMatchObject({ status: 0, stdout: "two\n" });

    const listed = await world.purgatory("list", "--json");

    expect(listed.stdout).toContain('"vm":"on"');
  }
);

test.skipIf(!hasMachines)(
  "a server goes on in a machine until that is turned off",
  async ({ machine: { id, world } }) => {
    const served = await world.purgatory(
      "exec",
      id,
      "sh",
      "-c",
      "nohup python3 -m http.server 38417 > /dev/null 2>&1 &"
    );

    expect(served.status).toBe(0);

    await vi.waitFor(
      async () => {
        const answer = await fetch("http://127.0.0.1:38417/notes.txt");

        await expect(answer.text()).resolves.toBe("original\n");
      },
      { interval: 200, timeout: 10_000 }
    );

    const stopped = await world.purgatory("vm", "stop", id);

    expect(stopped.status).toBe(0);
    await expect(fetch("http://127.0.0.1:38417/")).rejects.toThrow("fetch");
  }
);

test.skipIf(!hasMachines)(
  "a stopped command takes its processes along",
  async ({ machine: { id, world } }) => {
    const work = "sleep 60 & echo $! > pid; echo up; wait";

    const running = spawn(PURGATORY, ["exec", id, "sh", "-c", work], {
      cwd: world.project,
      env: world.env,
      stdio: ["ignore", "pipe", "ignore"],
    });

    await once(running.stdout, "data");
    const look = ["exec", id, "sh", "-c", "kill -0 $(cat pid)"];

    await expect(world.purgatory(...look)).resolves.toMatchObject({
      status: 0,
    });

    running.kill("SIGKILL");

    await vi.waitFor(
      async () => {
        const { status } = await world.purgatory(...look);

        expect(status).toBe(1);
      },
      { interval: 100, timeout: 10_000 }
    );
  }
);

test.skipIf(!hasMachines)(
  "a command gets no more than its machine has",
  async ({ machine: { id, world } }) => {
    const refused = await world.purgatory(
      "exec",
      id,
      "--allow",
      "example.com",
      "true"
    );

    expect(refused.status).toBe(125);
    expect(refused.stderr).toContain("code: still_running");
    expect(refused.stderr).toContain(
      `purgatory vm stop ${id} && purgatory vm start ${id} --allow example.com --listen 38417`
    );

    const blocked = await world.purgatory(
      "exec",
      id,
      "curl",
      "-s",
      "-m",
      "5",
      "https://example.com"
    );

    expect(blocked.status).not.toBe(0);
    expect(blocked.stderr).toContain("example.com");
  }
);

test.skipIf(!hasMachines)(
  "changes are accepted only after the machine is off",
  async ({ machine: { id, world } }) => {
    await world.purgatory("exec", id, "sh", "-c", "echo changed > notes.txt");

    for (const command of ["accept", "discard"]) {
      // oxlint-disable-next-line no-await-in-loop -- The second must not run while the first one looks at the sandbox.
      const refused = await world.purgatory(command, id);

      expect(refused.status).not.toBe(0);
      expect(refused.stderr).toContain(
        `fix: Turn it off first: purgatory vm stop ${id}`
      );
    }

    await world.purgatory("vm", "stop", id);

    const accepted = await world.purgatory("accept", id);

    expect(accepted.status).toBe(0);
    await expect(readFile(world.notes, "utf-8")).resolves.toBe("changed\n");
  }
);

test.skipIf(!hasMachines)(
  "a stopped command takes the processes of root along",
  async ({ machine: { id, world } }) => {
    const running = spawn(
      PURGATORY,
      ["exec", id, "sh", "-c", "sudo sleep 4242 & echo up; wait"],
      {
        cwd: world.project,
        env: world.env,
        stdio: ["ignore", "pipe", "ignore"],
      }
    );

    await once(running.stdout, "data");

    const isThere = async () => {
      const { stdout } = await world.purgatory(
        "exec",
        id,
        "sh",
        "-c",
        "cat /proc/[0-9]*/cmdline | tr '\\0' ' '"
      );

      return / sleep 4242|^sleep 4242/u.test(stdout);
    };

    await expect.poll(isThere, { timeout: 10_000 }).toBeTruthy();

    running.kill("SIGINT");
    await once(running, "exit");

    await expect.poll(isThere, { timeout: 10_000 }).toBeFalsy();
  }
);

test.skipIf(!hasMachines)(
  "commands run in a machine that has the Codex login, and accept can follow its end",
  async ({ world }) => {
    const payload = Buffer.from(
      JSON.stringify({ exp: Math.ceil(Date.now() / 1000) + 3600 })
    ).toString("base64url");

    await mkdir(path.join(world.env.HOME ?? "", ".codex"));
    await writeFile(
      path.join(world.env.HOME ?? "", ".codex/auth.json"),
      JSON.stringify({
        auth_mode: "chatgpt",
        tokens: {
          access_token: `head.${payload}.real`,
          account_id: "account",
          id_token: "a.b.real",
          refresh_token: "renewal",
        },
      })
    );

    const id = await start(world, "--auth", "codex");

    const ran = await world.purgatory(
      "exec",
      id,
      "sh",
      "-c",
      "grep -c real $HOME/.codex/auth.json; echo changed > notes.txt"
    );

    expect(ran).toMatchObject({ status: 0, stdout: "0\n" });

    await world.purgatory("vm", "stop", id);
    const accepted = await world.purgatory("accept", id);

    expect(accepted.status).toBe(0);
  }
);

test.skipIf(!hasMachines)(
  "a machine goes off with the program that it is for",
  async ({ world }) => {
    const app = spawn("sleep", ["60"]);

    try {
      await start(world, "--with", String(app.pid));
    } finally {
      app.kill();
    }

    await vi.waitFor(
      async () => {
        const { stdout } = await world.purgatory("list", "--json");

        expect(stdout).toContain('"vm":"off"');
      },
      { interval: 200, timeout: 15_000 }
    );
  }
);

test.skipIf(!hasMachines)(
  "nothing is left of a machine that is stopped while it starts",
  async ({ world: { env, logs, project, purgatory } }) => {
    const home = path.dirname(logs);
    await cloneParts(home);
    const made = await purgatory("create", "--vm", "--json");
    const id = /"id":"(?<id>\w+)"/u.exec(made.stdout)?.groups?.id ?? "";
    const machine = path.join(home, id, "machine.json");
    const app = spawn("sleep", ["60"]);

    const starting = spawn(
      PURGATORY,
      ["vm", "start", id, "--with", String(app.pid)],
      { env, cwd: project, stdio: "ignore" }
    );

    const closed = once(starting, "close");

    try {
      await vi.waitFor(() => {
        expect(existsSync(machine)).toBeTruthy();
      });
    } finally {
      app.kill();
      starting.kill();
      await closed;
    }

    expect(existsSync(machine)).toBeFalsy();

    const discarded = await purgatory("discard", id);

    expect(discarded.status).toBe(0);
  }
);

test.skipIf(!hasMachines)(
  "a machine with a broken disk says so",
  async ({ world }) => {
    await cloneParts(path.dirname(world.logs));
    const made = await world.purgatory("create", "--vm", "--json");
    const id = /"id":"(?<id>\w+)"/u.exec(made.stdout)?.groups?.id ?? "";
    await writeFile(
      path.join(path.dirname(world.logs), id, "disk.raw"),
      "broken"
    );
    const refused = await world.purgatory("vm", "start", id);

    expect(refused.status).toBe(125);
    expect(refused.stderr).toContain("code: sandbox_unavailable");
  }
);

test.skipIf(!hasMachines)(
  "a machine that an agent started goes off with the connection",
  async ({ world }) => {
    await cloneParts(path.dirname(world.logs));
    const agent = await connect(world, "auto", "--vm", "--env", "WHO=me");
    const started = await callFor(agent, "start_vm");
    const id = sandboxId(started);

    expect(id).not.toBe("");

    const both = await Promise.all([
      callFor(agent, "run", waitFor("one", "two")),
      callFor(agent, "run", waitFor("two", "one")),
    ]);

    expect(both.join(" ")).toMatch(/me\\n.*me\\n/u);

    const read = await callFor(agent, "read", { path: "one" });

    expect(read).toContain(String.raw`"me\n"`);

    const early = await callFor(agent, "diff");

    expect(early).toContain("call stop_vm, and then diff again");

    const refused = await callFor(agent, "discard");

    expect(refused).toContain("Here, that is stop_vm");

    const stopped = await callFor(agent, "stop_vm");

    expect(stopped).toContain("is off");

    await callFor(agent, "diff");
    await callFor(agent, "start_vm");

    const listed = await world.purgatory("list", "--json");

    expect(listed.stdout).toContain('"vm":"on"');

    await agent.close();

    await vi.waitFor(
      async () => {
        const { stdout } = await world.purgatory("list", "--json");

        expect(stdout).toContain('"vm":"off"');
      },
      { interval: 200, timeout: 15_000 }
    );
  }
);

test.skipIf(process.platform !== "darwin" || process.arch !== "arm64")(
  "no sandbox is left when its machine can't start",
  async ({ world }) => {
    const refused = await world.purgatory("vm", "start");

    expect(refused.status).toBe(125);
    expect(refused.stderr).toContain("code: vm_not_ready");
    expect(existsSync(path.join(path.dirname(world.logs), "vm"))).toBeFalsy();

    const listed = await world.purgatory("list", "--json");

    expect(listed.stdout).not.toContain('"id"');
  }
);

test.skipIf(!hasMachines)(
  "the parts of a machine can't go while it is on, and a sandbox stays without them",
  async ({ machine: { id, world } }) => {
    await world.purgatory("exec", id, "sh", "-c", "echo mine > new");
    const inUse = await world.purgatory("vm", "remove");

    expect(inUse.status).toBe(125);
    expect(inUse.stderr).toContain(`purgatory vm stop ${id}`);

    for (const options of [[], ["--purge"]]) {
      // oxlint-disable-next-line no-await-in-loop
      const refused = await world.purgatory("uninstall", ...options);

      expect(refused.status).toBe(125);
      expect(refused.stderr).toContain(`purgatory vm stop ${id}`);
    }

    await world.purgatory("vm", "stop", id);
    const removed = await world.purgatory("vm", "remove");

    expect(removed.status).toBe(0);
    expect(removed.stderr).toMatch(/Deleted the parts .*, about [\d.]+ GB/u);
    expect(removed.stderr).toContain(`You can still review ${id}.`);

    const again = await world.purgatory("vm", "remove");

    expect(again.stderr).toContain("There are no parts");

    const without = await world.purgatory("exec", id, "true");

    expect(without.stderr).toContain("purgatory vm setup");

    const accepted = await world.purgatory("accept", id);

    expect(accepted.status).toBe(0);
    await expect(
      readFile(path.join(world.project, "new"), "utf-8")
    ).resolves.toBe("mine\n");
  }
);
