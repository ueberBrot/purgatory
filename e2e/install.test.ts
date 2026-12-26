import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { chmod, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { arch, platform } from "node:process";

import { expect } from "vite-plus/test";

import { test as base } from "./world.ts";
import type { World } from "./world.ts";

const SCRIPT = path.join(import.meta.dirname, "../apps/site/public/install.sh");

const OWN = `purgatory-${platform === "darwin" ? "macos" : "linux"}-${
  arch === "x64" ? "x86_64" : arch
}.tar.gz`;

interface Releases {
  downloads: string[];
  install: (...variables: string[]) => ReturnType<World["run"]>;
  publish: (version: string, wish?: { sums?: string }) => Promise<void>;
}

const startReleases = async (world: World) => {
  const at = path.dirname(world.project);
  const files = new Map<string, Buffer>();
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
  const script = path.join(at, "install.sh");
  const text = await readFile(SCRIPT, "utf-8");

  await writeFile(
    script,
    text
      .replaceAll(
        "https://github.com/ueberBrot/purgatory",
        `http://127.0.0.1:${port}`
      )
      .replace("'=https'", "'=http'")
  );

  const releases: Releases = {
    downloads,
    install: async (...variables) =>
      await world.run("env", [...variables, "sh", script]),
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
  releases: { install, publish },
  world: { env },
}) => {
  await publish("0.1.0");
  const bin = path.join(env.HOME ?? "", "bin");
  const own = path.join(env.HOME ?? "", ".local/bin");
  const PATH = `PATH=${bin}:/usr/bin:/bin:/usr/sbin`;
  await mkdir(bin);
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
