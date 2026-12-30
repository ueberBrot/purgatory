import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  readdir,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { arch, platform } from "node:process";

import { expect, vi } from "vite-plus/test";

import { PURGATORY } from "./build-purgatory.ts";
import { test as base } from "./world.ts";
import type { World } from "./world.ts";

const SITE = path.join(import.meta.dirname, "../apps/site/public");

const CURL = `#!/bin/sh
for argument; do
  shift
  case $argument in
    =https) argument='=http' ;;
    https://github.com/ueberBrot/purgatory/*) argument=$SERVER/\${argument#*/purgatory/} ;;
    https://ueberbrot.github.io/purgatory/*) argument=$SERVER/\${argument##*/} ;;
  esac
  set -- "$@" "$argument"
done
exec /usr/bin/curl "$@"
`;

const OWN = `purgatory-${platform === "darwin" ? "macos" : "linux"}-${
  arch === "x64" ? "x86_64" : arch
}.tar.gz`;

interface Releases {
  bin: string;
  downloads: string[];
  install: (...variables: string[]) => ReturnType<World["run"]>;
  publish: (version: string, wish?: { sums?: string }) => Promise<void>;
}

const startReleases = async (world: World) => {
  const at = path.dirname(world.project);
  const bin = path.join(at, "bin");
  await mkdir(bin);

  const files = new Map<string, Buffer>(
    ["install.sh", "uninstall.sh"].map((name) => [
      `/${name}`,
      readFileSync(path.join(SITE, name)),
    ])
  );

  const downloads: string[] = [];
  let latest = "";

  const server = createServer((request, response) => {
    const wanted = request.url ?? "";
    const file = files.get(wanted);

    if (wanted === "/releases/latest") {
      const to = latest === "" ? "/releases" : `/releases/tag/v${latest}`;
      response.writeHead(302, { Location: to }).end();
    } else if (file === undefined) {
      response
        .writeHead(wanted.startsWith("/releases/download/") ? 404 : 200)
        .end();
    } else {
      downloads.push(wanted);
      response.end(file);
    }
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = address instanceof Object ? address.port : 0;
  await writeFile(
    path.join(bin, "curl"),
    CURL.replaceAll("$SERVER", `http://127.0.0.1:${port}`),
    { mode: 0o755 }
  );
  world.env.PATH = `${bin}:${world.env.PATH ?? ""}`;

  const releases: Releases = {
    bin,
    downloads,
    install: async (...variables) =>
      await world.run("env", [
        ...variables,
        "sh",
        path.join(SITE, "install.sh"),
      ]),
    publish: async (version, { sums } = {}) => {
      const folder = path.join(at, version);
      await mkdir(folder);
      await writeFile(
        path.join(folder, "purgatory"),
        `#!/bin/sh\necho "purgatory ${version}"\n`
      );
      await chmod(path.join(folder, "purgatory"), 0o755);

      const archive = execFileSync("tar", [
        "-czf",
        "-",
        "-C",
        folder,
        "purgatory",
      ]);

      const sum = createHash("sha256").update(archive).digest("hex");
      const from = `/releases/download/v${version}`;
      files.set(`${from}/${OWN}`, archive);
      files.set(
        `${from}/SHA256SUMS.txt`,
        Buffer.from(sums ?? `${"0".repeat(64)}  other.tar.gz\n${sum}  ${OWN}\n`)
      );
      latest = version;
    },
  };

  return {
    releases,
    stop: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
};

const test = base.extend<{ releases: Releases }>({
  releases: async ({ world }, use) => {
    const { releases, stop } = await startReleases(world);
    await use(releases);
    await stop();
  },
});

test("the script installs the latest release, and updates it when it runs again", async ({
  releases: { downloads, install, publish },
  world: { env, project, run },
}) => {
  const none = await install();

  expect(none).toStrictEqual({
    status: 1,
    stderr: "purgatory: There is no release yet.\n",
    stdout: "",
  });

  await publish("0.1.0");
  const first = await install();
  const folder = path.join(env.HOME ?? "", ".local/bin");
  const purgatory = path.join(folder, "purgatory");

  expect(first).toMatchObject({ status: 0, stderr: "" });
  expect(first.stdout).toContain(`Installed Purgatory 0.1.0 in ${folder}.\n`);
  await expect(run(purgatory, ["--version"])).resolves.toMatchObject({
    stdout: "purgatory 0.1.0\n",
  });

  downloads.splice(0);
  const again = await install();

  expect(again.stdout).toContain("Purgatory 0.1.0 is already installed");
  expect(downloads).toStrictEqual([]);

  await publish("0.2.0");
  const update = await install();

  expect(update.stdout).toContain("Updated Purgatory from 0.1.0 to 0.2.0");
  await expect(run(purgatory, ["--version"])).resolves.toMatchObject({
    stdout: "purgatory 0.2.0\n",
  });

  const older = await install(
    "PURGATORY_VERSION=v0.1.0",
    "PURGATORY_INSTALL_DIR=own bin"
  );

  expect(older.stdout).toContain(
    `Installed Purgatory 0.1.0 in ${project}/own bin.\n`
  );
  await expect(readdir(folder)).resolves.toStrictEqual(["purgatory"]);
});

test("the script installs nothing that the release doesn't name or that doesn't start", async ({
  releases: { install, publish },
  world: { env, run },
}) => {
  await publish("0.1.0");
  await install();
  const folder = path.join(env.HOME ?? "", ".local/bin");

  await publish("0.2.0", { sums: `${"0".repeat(64)}  ${OWN}\n` });
  const changed = await install();

  expect(changed.status).toBe(1);
  expect(changed.stderr).toContain("does not have the checksum");

  await publish("0.2.1", { sums: "" });
  const unnamed = await install();

  expect(unnamed.stderr).toContain("does not have the checksum");

  const missing = await install("PURGATORY_VERSION=9.9.9");

  expect(missing.stderr).toContain("Purgatory 9.9.9 could not be downloaded");
  await expect(readdir(folder)).resolves.toStrictEqual(["purgatory"]);
  await expect(
    run(path.join(folder, "purgatory"), ["--version"])
  ).resolves.toMatchObject({ stdout: "purgatory 0.1.0\n" });
});

test("the script says what else is needed", async ({
  releases: { bin, install, publish },
  world: { env },
}) => {
  await publish("0.1.0");
  const own = path.join(env.HOME ?? "", ".local/bin");
  const PATH = `PATH=${bin}:/usr/bin:/bin:/usr/sbin`;
  const unknown = await install(PATH);

  expect(unknown.stdout).toContain(`  export PATH="${own}:$PATH"\n`);

  await writeFile(path.join(bin, "purgatory"), "", { mode: 0o755 });
  const other = await install(PATH);

  expect(other.stdout).toContain(`another Purgatory first: ${bin}/purgatory\n`);

  await writeFile(
    path.join(bin, "uname"),
    "#!/bin/sh\necho MINGW64_NT-10.0\n",
    {
      mode: 0o755,
    }
  );
  const windows = await install(PATH);

  expect(windows).toMatchObject({ status: 1, stdout: "" });
  expect(windows.stderr).toContain("WSL2");
});

const installOwn = async ({ env }: World) => {
  const folder = path.join(env.HOME ?? "", ".local/bin");
  const purgatory = path.join(folder, "purgatory");
  await mkdir(folder, { recursive: true });
  await copyFile(PURGATORY, purgatory);

  return purgatory;
};

const replaceAgents = async (bin: string) => {
  const calls = path.join(bin, "calls");

  for (const [name, answer] of [
    ["claude", ""],
    ["codex", "echo \"No MCP server named 'purgatory' found.\""],
    ["pi", "echo It broke >&2; exit 1"],
  ]) {
    // oxlint-disable-next-line no-await-in-loop
    await writeFile(
      path.join(bin, name ?? ""),
      `#!/bin/sh\necho "$(basename "$0") $*" >> '${calls}'\n${answer}\n`,
      { mode: 0o755 }
    );
  }

  return () => readFileSync(calls, "utf-8");
};

test("an installed Purgatory upgrades itself", async ({
  releases: { bin, publish },
  world,
}) => {
  const purgatory = await installOwn(world);
  const early = await world.run(purgatory, ["upgrade"]);

  expect(early.status).toBe(125);
  expect(early.stderr).toContain("There is no release yet.");
  expect(early.stderr).toContain("Purgatory was not upgraded.");

  await publish("9.0.0");
  const upgraded = await world.run(purgatory, ["upgrade"]);

  expect(upgraded).toMatchObject({ status: 0, stderr: "" });
  expect(upgraded.stdout).toMatch(/Updated Purgatory from \S+ to 9\.0\.0 in/u);
  await expect(world.run(purgatory, ["--version"])).resolves.toMatchObject({
    stdout: "purgatory 9.0.0\n",
  });

  await installOwn(world);
  await writeFile(
    path.join(bin, "curl"),
    "#!/bin/sh\necho 'curl: (6) no network' >&2; exit 6\n"
  );
  const offline = await world.run(purgatory, ["upgrade"]);

  expect(offline.status).toBe(125);
  expect(offline.stderr).toContain("curl: (6) no network");
});

test("an uninstalled Purgatory is gone, also from the agents, but keeps the sandboxes", async ({
  releases: { bin },
  world,
}) => {
  const { env, project, run } = world;
  const calls = await replaceAgents(bin);
  const data = path.join(env.HOME ?? "", ".purgatory");
  const purgatory = await installOwn(world);
  const { stdout: id } = await run(purgatory, ["create"]);
  const copy = path.join(data, id.trim(), "project");
  const wait = "touch began; until [ -e go ]; do sleep 0.1; done";
  const command = run(purgatory, ["exec", id.trim(), "sh", "-c", wait]);

  await vi.waitFor(() => {
    expect(existsSync(path.join(copy, "began"))).toBeTruthy();
  }, 10_000);

  const early = await run(purgatory, ["uninstall"]);

  expect(early.status).toBe(125);
  expect(early.stderr).toContain("A command is still running in sandbox");
  expect(existsSync(purgatory)).toBeTruthy();

  await writeFile(path.join(copy, "go"), "");
  await command;
  const removed = await run(purgatory, ["uninstall"]);

  expect(removed.status).toBe(0);
  expect(removed.stderr).toContain("Claude Code no longer uses Purgatory.");
  expect(removed.stderr).not.toContain("Codex");
  expect(removed.stderr).toContain("Pi refused: It broke");
  expect(removed.stderr).toContain("still in ~/.purgatory");
  expect(calls()).toBe(
    "claude mcp remove --scope user purgatory\ncodex mcp remove purgatory\npi mcp remove purgatory\n"
  );
  expect(existsSync(purgatory)).toBeFalsy();

  await installOwn(world);

  const { stdout: kept } = await run(purgatory, ["list"]);

  expect(kept).toContain(project);

  const purged = await run(purgatory, ["uninstall", "--purge"]);

  expect(purged.stderr).toContain("Deleted 1 sandbox, the logs");
  expect(existsSync(purgatory) || existsSync(data)).toBeFalsy();
});

test("the script uninstalls Purgatory, even one that does not start", async ({
  releases: { bin },
  world,
}) => {
  const { env, run } = world;
  await replaceAgents(bin);
  const purgatory = await installOwn(world);
  await run(purgatory, ["create"]);

  const script =
    "curl -fsSL https://ueberbrot.github.io/purgatory/uninstall.sh";

  const removed = await run("sh", ["-c", `${script} | sh -s -- --purge`]);

  expect(removed).toMatchObject({ status: 0, stdout: "" });
  expect(removed.stderr).toContain(`from ${purgatory}.`);
  expect(existsSync(path.join(env.HOME ?? "", ".purgatory"))).toBeFalsy();

  await writeFile(purgatory, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const broken = await run("sh", ["-c", `${script} | sh`]);

  expect(broken).toMatchObject({ status: 0, stderr: "" });
  expect(broken.stdout).toContain("which did not start");
  expect(existsSync(purgatory)).toBeFalsy();

  const link = path.join(bin, "linked");

  for (const [origin, remover] of [
    ["../lib/node_modules/@ueberbrot/purgatory/run", "npm uninstall --global"],
    ["../Cellar/purgatory/1.0.0/bin/purgatory", "brew uninstall purgatory"],
    [undefined, "npm uninstall --global"],
  ]) {
    /* oxlint-disable no-await-in-loop */
    if (origin === undefined) {
      const shim = 'exec node "$0/../node_modules/@ueberbrot/purgatory/run"';
      await writeFile(link, `#!/bin/sh\n${shim}\n`, { mode: 0o755 });
    } else {
      await symlink(origin, link);
    }

    await symlink(link, purgatory);
    const packaged = await run("sh", ["-c", `${script} | sh`]);

    expect(packaged.stdout).toContain(remover);
    expect(packaged.status).toBe(1);

    await unlink(purgatory);
    await unlink(link);
    /* oxlint-enable no-await-in-loop */
  }

  env.PATH = `${bin}:/usr/bin:/bin:/usr/sbin`;
  const none = await run("sh", ["-c", `${script} | sh`]);

  expect(none).toMatchObject({ status: 0, stderr: "" });
  expect(none.stdout).toContain(
    `There is no Purgatory in ${path.dirname(purgatory)}, `
  );
});

test("in a terminal, nothing is deleted before somebody says yes", async ({
  releases: { bin },
  world,
}) => {
  const { env, project, run } = world;
  await replaceAgents(bin);
  const data = path.join(env.HOME ?? "", ".purgatory");
  const purgatory = await installOwn(world);
  await run(purgatory, ["run", "sh", "-c", "echo mine > new"]);
  await run(purgatory, ["create"]);

  const purge = async (more: string, word = "") => {
    // WARNING: The script of macOS reads no socket, and that is what Node gives it.
    const child = spawn(
      "sh",
      [
        "-c",
        platform === "linux"
          ? `cat | script -qc "$COMMAND" /dev/null`
          : `cat | script -q /dev/null /bin/sh -c "$COMMAND"`,
      ],
      {
        cwd: project,
        stdio: ["pipe", "pipe", "ignore"],
        env: {
          ...env,
          COMMAND: `'${purgatory}' uninstall --purge ${more}; echo Done`,
        },
      }
    );

    let shown = "";

    child.stdout.setEncoding("utf-8").on("data", (part: string) => {
      const before = shown;
      shown += part;

      if (shown.includes("Done")) {
        child.stdin.end();
      } else if (!before.includes("[y/N]") && shown.includes("[y/N]")) {
        child.stdin.write(`${word}\n`);
      }
    });

    await once(child, "close");

    return shown;
  };

  const refused = await purge("", "n");

  expect(refused).toContain("This deletes 2 sandboxes, the logs");
  expect(refused.split(project)).toHaveLength(2);
  expect(refused).toContain("Nothing was deleted.");

  const unseen = await purge(`2>'${path.join(bin, "unseen")}'`);

  expect(unseen).not.toContain("[y/N]");
  expect(readFileSync(path.join(bin, "unseen"), "utf-8")).toContain("--yes");
  expect(existsSync(purgatory) && existsSync(data)).toBeTruthy();

  const agreed = await purge("", "y");

  expect(agreed).toContain("Deleted 2 sandboxes, the logs");
  expect(existsSync(purgatory) || existsSync(data)).toBeFalsy();

  await installOwn(world);
  await run(purgatory, ["create"]);
  const inAdvance = await purge("--yes");

  expect(inAdvance).not.toContain("[y/N]");
  expect(existsSync(purgatory) || existsSync(data)).toBeFalsy();
});
