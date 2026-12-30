import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { symlink, writeFile } from "node:fs/promises";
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

const EFFECT_APP = `import { Sandbox } from "@ueberbrot/purgatory-effect";
import { SandboxToolkit, SandboxToolkitLayer } from "@ueberbrot/purgatory-effect/ai";
import { Effect, Layer, Stream } from "effect";

const program = Effect.gen(function* () {
  const sandbox = yield* Sandbox;
  const { handle } = yield* SandboxToolkit;
  yield* Stream.runDrain(yield* handle("writeFile", { content: "new", path: "new.txt" }));
  yield* sandbox.accept(yield* sandbox.changes);
  return yield* Effect.flip(sandbox.changes);
});

const layer = SandboxToolkitLayer.pipe(Layer.provideMerge(Sandbox.layer()));
const { reason } = await Effect.runPromise(program.pipe(Effect.provide(layer)));
console.log(reason._tag);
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

    const dist = path.join(project, "node_modules/@ueberbrot/purgatory/dist");

    expect(readdirSync(dist)).toStrictEqual(
      expect.arrayContaining(["mcp.js", "mcp.d.ts"])
    );
    expect(readFileSync(path.join(dist, "index.d.ts"), "utf-8")).not.toContain(
      "@modelcontextprotocol/client"
    );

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

test.for([
  { bin: "node/bin", install: ["npm", "install", "--global"] },
  { bin: ".bun/bin", install: ["bun", "add", "--global"] },
])(
  "a Purgatory for every project goes through what installed it: $install",
  async ({ bin, install: [manager = "", ...options] }, { registry, world }) => {
    const { env, run } = world;
    const home = env.HOME ?? "";
    const purgatory = path.join(home, bin, "purgatory");
    env.npm_config_registry = registry.url;
    env.npm_config_prefix = path.join(home, "node");
    env.BUN_INSTALL = path.join(home, ".bun");
    await run(manager, [...options, "@ueberbrot/purgatory"]);
    delete env.npm_config_prefix;

    const upgraded = await run(purgatory, ["upgrade"]);

    expect(upgraded.status).toBe(0);
    expect(upgraded.stderr).toContain(`purgatory: Running: ${manager} `);
    expect(upgraded.stderr).toContain(`${version} is the latest version.`);

    const removed = await run(purgatory, ["uninstall"]);

    expect(removed.status).toBe(0);
    expect(removed.stderr).toContain(`Removed Purgatory ${version}`);
    expect(existsSync(purgatory)).toBeFalsy();
  }
);

test("the package for Effect works with the program of the other one", async ({
  registry,
  world,
}) => {
  const { project, run } = world;
  await install(world, registry, "npm");
  await writeFile(path.join(project, "effect.ts"), EFFECT_APP);

  const added = await run("npm", [
    "install",
    "--legacy-peer-deps",
    "@ueberbrot/purgatory-effect",
  ]);

  expect(added.status).toBe(0);

  await symlink(
    path.join(root, "node_modules/effect"),
    path.join(project, "node_modules/effect")
  );

  await expect(run("node", ["effect.ts"])).resolves.toStrictEqual({
    status: 0,
    stderr: "",
    stdout: "unknown_sandbox\n",
  });
  expect(readFileSync(path.join(project, "new.txt"), "utf-8")).toBe("new");
});

test("the package of a project is left to the project", async ({
  registry,
  world,
}) => {
  const purgatory = await install(world, registry, "npm");

  for (const command of ["upgrade", "uninstall"]) {
    // oxlint-disable-next-line no-await-in-loop
    const refused = await world.run(purgatory, [command]);

    expect(refused.status).toBe(125);
    expect(refused.stderr).toContain("This Purgatory is part of a project");
  }

  expect(existsSync(purgatory)).toBeTruthy();
});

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
  expect(
    readFileSync(path.join(root, "apps/cli/package.blood"), "utf-8")
  ).toContain(`    version: "${version}"\n`);

  for (const folder of [...ARCHIVES.keys(), "purgatory-effect"]) {
    expect(manifestOf(folder).version).toBe(version);
  }
});
