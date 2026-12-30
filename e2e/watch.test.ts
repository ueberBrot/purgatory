import { mkdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import {
  appendFile,
  chmod,
  mkdir,
  rename,
  rmdir,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { platform } from "node:process";

import { expect } from "vite-plus/test";

import { watchTree } from "../packages/purgatory/src/tanstack-ai/watch.ts";
import { test } from "./world.ts";

test("a single file can be watched, but nothing that isn't there", async ({
  world: { notes, project },
}) => {
  const heard: string[] = [];

  const { listens, stop } = watchTree(notes, (_, name) => {
    heard.push(name);
  });

  await listens;
  await appendFile(notes, "more\n");

  await expect.poll(() => heard).toContain("");

  await writeFile(path.join(project, "new"), "new\n");
  await rename(path.join(project, "new"), notes);

  for (const line of ["one\n", "two\n", "three\n"]) {
    heard.splice(0);
    // oxlint-disable-next-line no-await-in-loop
    await appendFile(notes, line);

    // oxlint-disable-next-line no-await-in-loop
    await expect.poll(() => heard).toContain("");
  }

  stop();

  expect(new Set(heard)).toStrictEqual(new Set([""]));
  expect(() => watchTree(path.join(project, "nowhere"), () => {})).toThrow(
    "ENOENT"
  );
});

test.skipIf(platform !== "darwin")(
  "stopping a watcher reports the last edit and never descends through a replacement link",
  async ({ world: { env, notes, project } }) => {
    const at = path.join(project, "a");
    const outside = path.join(env.HOME ?? "", "outside");
    await mkdir(at);
    await mkdir(outside);
    await writeFile(path.join(at, "old"), "");
    await writeFile(path.join(outside, "private"), "");
    const heard = new Set<string>();

    const { listens, stop } = watchTree(project, (_, name) => {
      heard.add(name);
    });

    await listens;
    await appendFile(notes, "more\n");
    renameSync(at, path.join(project, "moved"));
    symlinkSync(outside, at);
    stop();

    expect(heard).toContain("notes.txt");
    expect(heard).toContain("moved/old");
    expect(heard).not.toContain("a/private");
  }
);

test.skipIf(platform !== "darwin")(
  "growing past the scan limit still reports pending edits on stop",
  async ({ world: { notes, project } }) => {
    for (let index = 1; index < 2048; index += 1) {
      writeFileSync(path.join(project, String(index)), "");
    }

    const heard = new Set<string>();

    const { listens, stop } = watchTree(project, (_, name) => {
      heard.add(name);
    });

    await listens;
    writeFileSync(notes, "changed");
    writeFileSync(path.join(project, "extra"), "");
    stop();

    expect(heard).toContain("notes.txt");
    expect(heard).toContain("extra");
  }
);

test.skipIf(platform !== "linux")(
  "a folder is still watched after it changed itself",
  async ({ world: { project } }) => {
    const at = path.join(project, "a");
    const again = path.join(project, "again");
    await mkdir(path.join(at, "inside"), { recursive: true });
    await mkdir(again);
    await writeFile(path.join(at, "inside/file"), "");
    const heard = new Set<string>();

    const { listens, stop } = watchTree(project, (_, name) => {
      heard.add(name);
    });

    await listens;
    let marks = 0;

    const heardBy = async (act: () => Promise<void>) => {
      heard.clear();
      await act();
      marks += 1;
      const mark = `mark-${marks}`;
      await mkdir(path.join(project, mark));

      await expect.poll(() => heard).toContain(mark);

      return [...heard].filter((name) => !name.startsWith("mark-")).toSorted();
    };

    await expect(
      heardBy(async () => {
        await chmod(at, 0o700);
        await chmod(project, 0o700);
      })
    ).resolves.toStrictEqual(["a"]);

    await expect(
      heardBy(async () => {
        await appendFile(path.join(at, "inside/file"), "more");
        await writeFile(path.join(at, "a"), "");
      })
    ).resolves.toStrictEqual(["a/a", "a/inside/file"]);

    await expect(
      heardBy(async () => {
        await rename(path.join(at, "a"), path.join(project, "b"));
      })
    ).resolves.toStrictEqual(["a/a", "b"]);

    await expect(
      heardBy(async () => {
        await rmdir(again);
        await mkdir(again);
      })
    ).resolves.toStrictEqual(["again"]);

    await expect(
      heardBy(async () => {
        await writeFile(path.join(again, "file"), "");
      })
    ).resolves.toStrictEqual(["again/file"]);

    stop();
  }
);

test.skipIf(platform !== "linux")(
  "a link in the place of a watched folder leads nowhere",
  async ({ world: { env, project } }) => {
    const at = path.join(project, "a");
    const outside = path.join(env.HOME ?? "", "outside");
    await mkdir(path.join(at, "home"), { recursive: true });
    await mkdir(path.join(outside, "home/user/secret"), { recursive: true });
    const heard = new Set<string>();

    const { listens, stop } = watchTree(project, (_, name) => {
      heard.add(name);
    });

    await listens;
    mkdirSync(path.join(at, "home/user"));
    renameSync(at, path.join(project, "x"));
    symlinkSync(outside, at);

    await expect.poll(() => heard).toContain("x/home/user");

    await mkdir(path.join(outside, "home/user/later"));
    await mkdir(path.join(project, "end"));

    await expect.poll(() => heard).toContain("end");

    stop();

    expect([...heard].toSorted()).toStrictEqual([
      "a",
      "a/home/user",
      "end",
      "x",
      "x/home",
      "x/home/user",
    ]);
  }
);
