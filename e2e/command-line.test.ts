import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { readdirSync, statSync } from "node:fs";
import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { platform } from "node:process";
import { setImmediate } from "node:timers/promises";

import { expect } from "vite-plus/test";

import { PURGATORY } from "./build-purgatory.ts";
import { test } from "./world.ts";

test("a run that can't start says why, and leaves no sandbox", async ({
  world: { purgatory },
}) => {
  const lost = await purgatory("run", "--cwd", "nowhere", "ls");

  expect(lost.status).toBe(125);
  expect(lost.stderr).toContain("There is no folder nowhere in the sandbox");

  const missing = await purgatory("run", "no-such-program");

  expect(missing.status).toBe(127);
  expect(missing.stderr).toContain("There is no program 'no-such-program'");

  const list = await purgatory("list");

  expect(list.stderr).toContain("No sandboxes");
});

test("a folder outside of the copy is refused", async ({
  world: { purgatory },
}) => {
  for (const folder of ["..", "../..", "/etc"]) {
    // oxlint-disable-next-line no-await-in-loop
    const ran = await purgatory("run", "--cwd", folder, "ls");

    expect(ran.status).toBe(125);
    expect(ran.stderr).toContain(`The folder ${folder} is outside`);
  }
});

test("files in the way get advice that harms nothing", async ({
  world: { purgatory, project },
}) => {
  await mkdir(path.join(project, "src"));
  await writeFile(path.join(project, "src/app.js"), "app\n");
  await writeFile(path.join(project, "src/.env"), "SECRET=1\n");
  await purgatory("run", "sh", "-c", "rm -r src; echo file > src");

  const refused = await purgatory("accept");

  expect(refused.stderr).toContain("src/.env");
  expect(refused.stderr).not.toContain("git apply");

  await rename(path.join(project, "src/.env"), path.join(project, "../.env"));

  await expect(purgatory("accept")).resolves.toMatchObject({ status: 0 });
  await expect(readFile(path.join(project, "src"), "utf-8")).resolves.toBe(
    "file\n"
  );
});

test("what accept leaves behind is named", async ({
  world: { purgatory, project },
}) => {
  await writeFile(path.join(project, ".env"), "SECRET=1\n");
  const ran = await purgatory("run", "sh", "-c", "echo A=1 > .env; echo > new");

  expect(ran.stderr).toContain("Accept won't copy .env");

  const accepted = await purgatory("accept");

  expect(accepted.stderr).toContain("Not copied: .env");
});

// WARNING: On macOS, Purgatory would try to end the process, so nothing safe can stand for one that it can't end.
test.skipIf(platform !== "linux")(
  "a process that outlived its command is named wherever changes are read or accepted",
  async ({ world: { env, purgatory } }) => {
    const ran = await purgatory("run", "sh", "-c", "echo > new");
    const id = /Sandbox (?<id>\w+)/u.exec(ran.stderr)?.groups?.id ?? "";
    const survivor = spawn("sleep", ["60"], { detached: true });

    await writeFile(
      path.join(env.HOME ?? "", ".purgatory", id, "leftovers"),
      `${survivor.pid} run\n`
    );

    const report = await purgatory("diff", id, "--json");
    const diff = await purgatory("diff", id);
    const accepted = await purgatory("accept", id);
    survivor.kill();

    expect(JSON.parse(report.stdout)).toMatchObject({ leftovers: true });
    expect(diff.stderr).toContain("It can still change the copy.");
    expect(accepted.stderr).toContain("It can still change the copy.");
    expect(accepted.status).toBe(0);
  }
);

test("commits on another branch are named, and stay when the rest is accepted", async ({
  world: { purgatory, project },
}) => {
  const git = "git -c user.name=a -c user.email=a@example.com";

  const ran = await purgatory(
    "run",
    "sh",
    "-c",
    `git init -q -b main; git add .; ${git} commit -qm one; git switch -qc side; echo 2 > new; git add new; ${git} commit -qm two; git switch -q main`
  );

  const id = /Sandbox (?<id>\w+)/u.exec(ran.stderr)?.groups?.id ?? "";

  expect(ran.stderr).toContain(
    "Accept leaves 1 commit in the sandbox: side. To bring the changes too: purgatory exec"
  );

  await purgatory("diff", id);
  const accepted = await purgatory("accept", id);

  expect(accepted.stderr).toContain("Accept leaves 1 commit in the sandbox");

  await purgatory("exec", id, "git", "merge", "side");

  await expect(purgatory("accept", id)).resolves.toMatchObject({ status: 125 });

  await purgatory("diff", id);
  await purgatory("accept", id);

  await expect(readFile(path.join(project, "new"), "utf-8")).resolves.toBe(
    "2\n"
  );
  await expect(purgatory("diff", id)).resolves.toMatchObject({ status: 125 });
});

test("commits arrive as a branch, and the files stay as they are", async ({
  world: { env, git, purgatory, project },
}) => {
  const ignores = path.join(env.HOME ?? "", ".config/git");
  await mkdir(ignores, { recursive: true });
  await writeFile(path.join(ignores, "ignore"), ".env\n*.local\n");
  await git("init", "-q", "-b", "main");
  await git("add", ".");
  await git("commit", "-qm", "one");
  await writeFile(path.join(project, ".env"), "KEY=1\n");

  const ran = await purgatory(
    "run",
    "sh",
    "-c",
    "echo 2 > new; git add new; git -c user.name=b -c user.email=b@example.com commit -qm two; echo 3 > rest; echo 4 > my.local; echo KEY=2 > .env"
  );

  expect(ran.stderr).toContain("--branch NAME");

  const refused = await purgatory("accept", "--branch", "main");

  expect(refused.status).toBe(125);
  expect(refused.stderr).toContain("main");

  const accepted = await purgatory("accept", "--branch", "feat/new");

  expect(accepted).toMatchObject({ status: 0 });
  expect(accepted.stderr).toContain("Made the branch feat/new: 2 commits.");
  expect(accepted.stderr).toContain("because git ignores it: my.local");
  expect(accepted.stderr).toContain("Not copied: .env");
  await expect(git("status", "--short", "--branch")).resolves.toBe("## main\n");
  await expect(git("log", "--format=%s", "feat/new")).resolves.toMatch(
    /^Changes in Purgatory sandbox \w+ that were not committed\ntwo\none\n$/u
  );
  await expect(git("show", "feat/new:rest")).resolves.toBe("3\n");
});

test("a run accepts by itself only when the command succeeds", async ({
  world: { purgatory, notes },
}) => {
  const failed = await purgatory(
    "run",
    "--accept",
    "sh",
    "-c",
    "echo broken > notes.txt; exit 3"
  );

  expect(failed.status).toBe(3);
  expect(failed.stderr).toContain("Accepted nothing");
  await expect(readFile(notes, "utf-8")).resolves.toBe("original\n");

  const ran = await purgatory(
    "run",
    "--accept",
    "sh",
    "-c",
    "echo done > notes.txt"
  );

  expect(ran.status).toBe(0);
  expect(ran.stderr).toContain("Accepted 1 change");
  await expect(readFile(notes, "utf-8")).resolves.toBe("done\n");

  const { stdout } = await purgatory("list");

  expect(stdout).toMatch(/^[\da-f]{12} [^\n]*\n$/u);
});

test("the settings for other agents name the whole path", async ({
  world: { purgatory, project },
}) => {
  const settings = await purgatory("mcp", "config", "--project", ".");

  expect(settings.stdout).toContain(JSON.stringify(project));

  const wrong = await purgatory("mcp", "add", "claude", "--project", "nowhere");

  expect(wrong.status).toBe(125);
  expect(wrong.stderr).toContain("nowhere is not a folder");
});

test("after a conflict, a merge keeps both sides", async ({
  world: { purgatory, notes, run },
}) => {
  await writeFile(notes, "1\n2\n3\n4\n");
  await purgatory("run", "perl", "-pi", "-e", "s/^1$/theirs/", "notes.txt");
  await appendFile(notes, "mine\n");

  const refused = await purgatory("accept");

  expect(refused.status).toBe(125);

  const [, advice = ""] = refused.stderr.split(
    "To keep both sides: purgatory "
  );

  const merged = await run(PURGATORY, advice.trim().split(" "));

  expect(merged).toMatchObject({ status: 0 });
  await expect(readFile(notes, "utf-8")).resolves.toBe(
    "theirs\n2\n3\n4\nmine\n"
  );
});

test("single files can go into the project while the others wait", async ({
  world: { purgatory, notes, project, run },
}) => {
  await purgatory(
    "run",
    "sh",
    "-c",
    "echo 2 >> notes.txt; echo > a; echo > 'b c'"
  );

  const one = await purgatory("diff", "--list", "notes.txt");

  expect(one.stdout).toContain("notes.txt");
  expect(one.stdout).not.toContain("b c");

  const accepted = await purgatory("accept", "--", "a");

  expect(accepted).toMatchObject({ status: 0 });
  expect(accepted.stderr).toContain("2 changes to review");
  await expect(readdir(project)).resolves.toHaveLength(2);

  await writeFile(notes, "0\noriginal\n");
  const refused = await purgatory("accept", "./notes.txt");

  const [, advice = ""] = refused.stderr.split(
    "To keep both sides: purgatory "
  );

  await run(PURGATORY, advice.trim().split(" "));

  await expect(readFile(notes, "utf-8")).resolves.toBe("0\noriginal\n2\n");

  const last = await purgatory("accept", "b c");

  expect(last.stderr).toContain("Nothing to review");

  const { stdout } = await purgatory("logs", "--json");

  expect(stdout).toContain('"stays":true');
});

test("changes that don't fit together are named before accepting", async ({
  world: { purgatory, notes },
}) => {
  await writeFile(notes, "1\n");
  await purgatory("run", "sh", "-c", "echo theirs > notes.txt");
  await writeFile(notes, "mine\n");

  const list = await purgatory("diff", "--list");

  expect(list.stdout).toContain("accept will refuse:\n  notes.txt");

  const refused = await purgatory("accept", "--merge");

  expect(refused.status).toBe(125);
  await expect(purgatory("accept")).resolves.toStrictEqual(refused);
  expect(refused.stderr).toContain("   fix: Make them the same");
  await expect(readFile(notes, "utf-8")).resolves.toBe("mine\n");
});

test("a patch without all changes says so", async ({
  world: { purgatory },
}) => {
  await purgatory(
    "run",
    "sh",
    "-c",
    "head -c 100 /dev/zero > image; echo > text"
  );
  const diff = await purgatory("diff");

  expect(diff.stdout).toContain("+++ b/text");
  expect(diff.stderr).toContain("Not in the patch");
  expect(diff.stderr).toContain("image");

  const json = await purgatory("diff", "--json");

  expect(json).toMatchObject({ status: 0, stderr: "" });
  expect(json.stdout).toMatch(/^\{.*"path":"image".*"not_shown":true.*\}\n$/u);
});

test("each command has its own help", async ({ world: { purgatory } }) => {
  const help = await purgatory("help", "run");

  expect(help).toMatchObject({ status: 0, stderr: "" });
  expect(help.stdout).toContain("--allow HOST");
  expect(help.stdout).not.toContain("purgatory accept");
  await expect(purgatory("run", "--help")).resolves.toStrictEqual(help);

  const accept = await purgatory("accept", "--help");

  expect(accept.stdout).toMatch(
    /With paths, only those,\s+and the sandbox stays/u
  );
});

test("a log outlives its sandbox, and reads as text or as JSON", async ({
  world: { logs, purgatory, project },
}) => {
  await purgatory("run", "--env", "TOKEN=hidden", "sh", "-c", "echo new > new");
  await purgatory("accept");

  const { stdout } = await purgatory("logs", "--json");

  const entries: unknown = JSON.parse(
    `[${stdout.trim().replaceAll("\n", ",")}]`
  );

  expect(entries).toMatchObject([
    { event: "created", project },
    { command: ["sh", "-c", "echo new > new"], env: ["TOKEN"] },
    { blocked: [], event: "ended", status: 0 },
    { changes: 1, event: "accepted" },
  ]);
  expect(stdout).not.toContain("hidden");

  const list = await purgatory("logs");
  const [id = ""] = list.stdout.split(" ");
  const told = await purgatory("logs", id);

  expect(told.stdout).toContain("$ sh -c 'echo new > new'");
  expect(told.stdout).toContain("✓ Accepted 1 change");
  await expect(readdir(logs)).resolves.toStrictEqual([`${id}.jsonl`]);
});

test("a log that is followed goes on until the sandbox is gone", async ({
  world: { purgatory },
}) => {
  const created = await purgatory("create", "--log-output");
  const id = created.stdout.trim();
  const following = purgatory("logs", id, "--follow");
  await purgatory("exec", id, "echo", "said");
  await purgatory("discard", id);
  const { stdout } = await following;

  expect(stdout).toMatch(/\$ echo said\n +│ said\n +✓ Succeeded/u);
  expect(stdout).toContain("Discarded the sandbox");
});

test("output is logged only when asked for", async ({
  world: { purgatory },
}) => {
  const print = ["sh", "-c", "echo said; echo wrong >&2"];
  const quiet = await purgatory("run", ...print);
  const without = await purgatory("logs", "--json");

  expect(without.stdout).not.toContain('"output"');

  await purgatory("discard");
  const ran = await purgatory("run", "--log-output", ...print);
  const logged = await purgatory("logs", "--json");

  expect(logged.stdout).toContain('"stream":"stdout","text":"said\\n"');
  expect(logged.stdout).toContain('"stream":"stderr","text":"wrong\\n"');
  expect([quiet.stdout, ran.stdout]).toStrictEqual(["said\n", "said\n"]);

  await purgatory("discard");
  await purgatory("run", "--no-log", "true");
  const { stdout } = await purgatory("logs");

  expect(stdout.trim().split("\n")).toHaveLength(2);
});

test("a command ends with Purgatory, also when nobody reads its output", async ({
  world: { env, purgatory, project },
}) => {
  const created = await purgatory("create", "--log-output");

  const start = async (seconds: string) => {
    const child = spawn(
      PURGATORY,
      [
        "exec",
        created.stdout.trim(),
        "sh",
        "-c",
        `echo ready; sleep 0.5; echo more; sleep ${seconds}`,
      ],
      { env, cwd: project, stdio: ["ignore", "pipe", "ignore"] }
    );

    await child.stdout[Symbol.asyncIterator]().next();

    return child;
  };

  const stops = {
    131: (child: ChildProcess) => child.kill("SIGQUIT"),
    141: (child: ChildProcess) => child.stdout?.destroy(),
  };

  for (const [status, stop] of Object.entries(stops)) {
    const seconds = `60.${process.pid}${status}`;
    // oxlint-disable-next-line no-await-in-loop
    const child = await start(seconds);
    stop(child);
    // oxlint-disable-next-line no-await-in-loop
    await once(child, "exit");

    expect(child.exitCode).toBe(Number(status));
    // oxlint-disable-next-line no-await-in-loop
    await expect.poll(() => pgrepStatus(seconds)).toBe(1);
  }
});

test("a run can be stopped while nobody reads what it prints", async ({
  world: { env, logs, project },
}) => {
  const child = spawn(PURGATORY, ["run", "--log-output", "yes"], {
    env,
    cwd: project,
    stdio: ["ignore", "pipe", "ignore"],
  });

  const ended = once(child, "exit");
  await once(child.stdout, "readable");
  let before = 0;

  const isStuck = async () => {
    const [name = ""] = await readdir(logs);
    const { size } = await stat(path.join(logs, name));
    const hasStopped = size > 0 && size === before;
    before = size;

    return hasStopped;
  };

  await expect.poll(isStuck, { interval: 200 }).toBeTruthy();

  child.kill("SIGTERM");
  await ended;

  expect(child.exitCode).toBe(143);
});

test("a stopped run ends, even if nobody reads its last notes", async ({
  world: { env, logs, project },
}) => {
  for (const [index, options] of [[], ["--log-output"]].entries()) {
    const child = spawn(
      PURGATORY,
      [
        "run",
        ...options,
        "sh",
        "-c",
        "curl -s https://blocked.example/; exec yes >&2",
      ],
      { env, cwd: project, stdio: ["ignore", "ignore", "pipe"] }
    );

    const ended = once(child, "exit");

    let before = 0;
    child.stderr.once("readable", () => {});

    const isStuck = () => {
      const { readableLength } = child.stderr;
      const hasStopped = readableLength > 0 && readableLength === before;
      before = readableLength;

      return hasStopped;
    };

    const isBlocked = async () => {
      const files = await readdir(logs).catch(() => []);

      const texts = await Promise.all(
        files.map(
          async (name) => await readFile(path.join(logs, name), "utf-8")
        )
      );

      return texts.filter((text) => text.includes('"event":"blocked"')).length;
    };

    // oxlint-disable-next-line no-await-in-loop
    await expect.poll(isBlocked).toBe(index + 1);

    // oxlint-disable-next-line no-await-in-loop
    await expect.poll(isStuck, { interval: 200 }).toBeTruthy();

    child.kill("SIGTERM");
    // oxlint-disable-next-line no-await-in-loop
    await ended;

    expect(child.exitCode).toBe(143);
  }
});

const NO_FOLDERS = Array.from({ length: 10_000 }, (_, at) => `/no/${at}`);
const SLOW_START = `PATH=${NO_FOLDERS.join(":")}:/usr/bin:/bin`;

test("a run that is stopped before its command starts accepts nothing", async ({
  world: { env, logs, project },
}) => {
  await mkdir(logs, { recursive: true });
  const old = Array.from({ length: 2000 }, (_, index) => `old-${index}.jsonl`);
  await Promise.all(
    old.map(async (name) => {
      await writeFile(path.join(logs, name), "");
    })
  );

  const child = spawn(
    PURGATORY,
    ["run", "--accept", "--env", SLOW_START, "touch", "marker"],
    { env, cwd: project, stdio: "ignore" }
  );

  const ended = once(child, "exit");
  let found = old;

  const latest = performance.now() + 20_000;

  // WARNING: Nothing may wait here, or the command starts first. So neither the end of the child nor the test's own limit shows.
  while (found.length === old.length && performance.now() < latest) {
    found = readdirSync(logs);
  }

  expect(found.length).toBeGreaterThan(old.length);

  child.kill("SIGTERM");
  await ended;

  expect(child.exitCode).toBe(143);
  expect(readdirSync(project)).toStrictEqual(["notes.txt"]);
});

test("a command that is stopped before it starts never runs", async ({
  world: { env, logs, project, purgatory },
}) => {
  const { stdout } = await purgatory("create");
  const [name = ""] = readdirSync(logs);
  const log = path.join(logs, name);
  const before = statSync(log).size;
  let size = before;

  const child = spawn(
    PURGATORY,
    ["exec", stdout.trim(), "--env", SLOW_START, "true"],
    { env, cwd: project, stdio: "ignore" }
  );

  const ended = once(child, "exit");
  const latest = performance.now() + 20_000;

  // WARNING: Nothing may wait here, or the command starts first. So neither the end of the child nor the test's own limit shows.
  while (size === before && performance.now() < latest) {
    ({ size } = statSync(log));
  }

  expect(size).toBeGreaterThan(before);

  child.kill("SIGTERM");
  await ended;

  expect(child.exitCode).toBe(143);
});

test("an accept that is stopped can go on later", async ({
  world: { env, purgatory, project },
}) => {
  const child = spawn(
    PURGATORY,
    ["run", "--accept", "sh", "-c", "seq 2000 | xargs touch"],
    { env, cwd: project, stdio: "ignore" }
  );

  const ended = once(child, "exit");

  while (readdirSync(project).length === 1 && child.exitCode === null) {
    // oxlint-disable-next-line no-await-in-loop
    await setImmediate();
  }

  child.kill("SIGTERM");
  await ended;

  expect(child.signalCode).toBe("SIGTERM");
  expect(readdirSync(project).length).toBeLessThan(2001);

  await expect(purgatory("accept")).resolves.toMatchObject({ status: 0 });

  expect(readdirSync(project)).toHaveLength(2001);
});

const pgrepStatus = (seconds: string) =>
  spawnSync("pgrep", ["-f", `sleep ${seconds}`]).status;

test("the settings come from a file, and a mistake in it is named", async ({
  world: { configure, purgatory },
}) => {
  await configure("Config {\n  log: off\n}\n");
  const refused = await purgatory("run", "true");

  expect(refused.status).toBe(125);
  expect(refused.stderr).toMatch(
    /Line 2 of .*purgatory\.blood: log can't be off\.\n {3}code: bad_settings\n {3}fix: Write true or false\./u
  );

  await configure("Config { log: false }");
  await purgatory("run", "true");
  const { stdout } = await purgatory("logs");

  expect(stdout).toBe("");
});

test("a new settings file works as it is", async ({ world: { purgatory } }) => {
  const made = await purgatory("config", "init", "--json");
  const again = await purgatory("config", "init");

  expect(made.stderr).toContain("purgatory.json");
  expect(again).toMatchObject({ status: 125 });

  const { stdout } = await purgatory("config");

  expect(stdout).toMatch(/log +true/u);
});

test("a stored key is only used where it belongs", async ({
  world: { purgatory, run },
}) => {
  const set = 'printf "%s\\n" "$1" | "$0" key set MY_KEY';
  const spoiled = await run("sh", ["-c", set, PURGATORY, "two words"]);
  const stored = await run("sh", ["-c", set, PURGATORY, "sk-secret"]);

  expect([spoiled.status, stored.status]).toStrictEqual([125, 0]);
  expect(stored.stderr).toContain("--key MY_KEY@HOST");

  const list = await purgatory("key", "list");

  expect(list.stdout).toBe("MY_KEY\n");

  const key = ["--key", "MY_KEY@a.example"];
  const shown = await purgatory("run", ...key, "sh", "-c", 'echo "$MY_KEY"');

  expect(shown.stdout).toMatch(/^sk-purgatory[0-9a-f]{32}\n$/u);

  await expect(purgatory("key", "remove", "MY_KEY")).resolves.toMatchObject({
    status: 0,
  });

  const refused = await purgatory("run", ...key, "true");

  expect(refused.status).toBe(125);
  expect(refused.stderr).toContain("code: no_login");
  expect(refused.stderr).toContain("purgatory key set MY_KEY");
});
