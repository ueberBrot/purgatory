import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, readdirSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { arch, platform } from "node:process";

import { expect } from "vite-plus/test";

import { PURGATORY } from "./build-purgatory.ts";
import { manifestOf, startRegistry } from "./registry.ts";
import type { Registry } from "./registry.ts";
import { makeTemp, removeTemp, test as base } from "./world.ts";
import type { World } from "./world.ts";

const { version } = manifestOf("purgatory");
const own = `purgatory-${platform}-${arch}`;
const root = path.join(import.meta.dirname, "..");

const ARCHIVES = new Map([
  ["purgatory-darwin-arm64", "purgatory-macos-arm64.tar.gz"],
  ["purgatory-linux-arm64", "purgatory-linux-arm64.tar.gz"],
  ["purgatory-linux-x64", "purgatory-linux-x86_64.tar.gz"],
]);

const packOwn = (temp: string) => {
  const to = path.join(temp, "packages");
  const archive = path.join(temp, ARCHIVES.get(own) ?? "");
  copyFileSync(PURGATORY, path.join(temp, "purgatory"));
  execFileSync("tar", ["-czf", archive, "-C", temp, "purgatory"]);
  execFileSync("vp", ["run", "pack", temp, to], { cwd: root });

  return to;
};

const test = base.extend<{ registry: Registry }>({
  registry: [
    // oxlint-disable-next-line no-empty-pattern -- Vitest reads the fixtures that a fixture needs from this pattern.
    async ({}, use) => {
      const temp = await makeTemp();

      try {
        const registry = await startRegistry(packOwn(temp));

        await use(registry);
        await registry.stop();
      } finally {
        await removeTemp(temp);
      }
    },
    { scope: "file" },
  ],
});

const APP = `import { openSandbox } from "@ueberbrot/purgatory";
import type { Change } from "@ueberbrot/purgatory";

const [id = ""] = process.argv.slice(2);
const sandbox = await openSandbox(id);
const read = await sandbox.changes();
console.log(read.changes.map((change: Change) => change.path).join());
await sandbox.accept(read);
`;

const install = async (
  { project, run }: World,
  registry: Registry,
  manager: string,
  ...options: string[]
) => {
  registry.downloads.splice(0);
  await writeFile(path.join(project, ".npmrc"), `registry=${registry.url}\n`);
  await writeFile(path.join(project, "package.json"), '{"type":"module"}\n');
  await writeFile(path.join(project, "app.ts"), APP);

  const { status, stderr } = await run(manager, [
    manager === "npm" ? "install" : "add",
    "@ueberbrot/purgatory",
    ...options,
  ]);

  if (status !== 0) {
    throw new Error(stderr);
  }

  return path.join(project, "node_modules/.bin/purgatory");
};

test.for(["npm", "bun"])(
  "%s installs the program for this system, and only that one",
  async (manager, { registry, world }) => {
    const { env: ownEnv, notes, project, run } = world;
    const purgatory = await install(world, registry, manager);

    expect(new Set(registry.downloads)).toStrictEqual(
      new Set(["purgatory", own])
    );

    for (const name of ["purgatory", own]) {
      expect(
        readdirSync(path.join(project, "node_modules/@ueberbrot", name))
      ).toStrictEqual(
        expect.arrayContaining(["LICENSE", "NOTICE", "licenses"])
      );
    }

    await expect(run(purgatory, ["--version"])).resolves.toStrictEqual({
      status: 0,
      stderr: "",
      stdout: `purgatory ${version}\n`,
    });

    const ran = await run(purgatory, [
      "run",
      "sh",
      "-c",
      "echo changed > notes.txt; exit 3",
    ]);

    expect(ran.status).toBe(3);

    const list = await run(purgatory, ["list"]);
    const [id = ""] = list.stdout.split(" ");

    await expect(run("node", ["app.ts", id])).resolves.toStrictEqual({
      status: 0,
      stderr: "",
      stdout: "notes.txt\n",
    });
    expect(readFileSync(notes, "utf-8")).toBe("changed\n");

    const child = spawn(purgatory, ["run", "sh", "-c", "echo up; sleep 60"], {
      cwd: project,
      env: ownEnv,
      stdio: ["ignore", "pipe", "ignore"],
    });

    const ended = once(child, "exit");

    await expect(once(child.stdout, "data")).resolves.toStrictEqual([
      Buffer.from("up\n"),
    ]);

    child.kill();

    await expect(ended).resolves.toStrictEqual([143, null]);
  }
);

test("without a program for this system, the command says where there is one", async ({
  registry,
  world,
}) => {
  const purgatory = await install(world, registry, "npm", "--omit=optional");
  const ran = await world.run(purgatory, ["--version"]);

  expect(ran.status).toBe(125);
  expect(ran.stderr).toContain("Purgatory runs on macOS on Apple silicon");
});

test("everything has the same version", async ({ world: { purgatory } }) => {
  const said = await purgatory("--version");

  expect(said.stdout).toBe(`purgatory ${version}\n`);
  expect(readFileSync(path.join(root, "package.blood"), "utf-8")).toContain(
    `    version: "${version}"\n`
  );

  for (const folder of ARCHIVES.keys()) {
    expect(manifestOf(folder).version).toBe(version);
  }
});
