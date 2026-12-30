import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { RequestListener } from "node:http";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { platform } from "node:process";
import { text } from "node:stream/consumers";

import { LLMock } from "@copilotkit/aimock";
import { test as base, vi } from "vite-plus/test";

import { PURGATORY } from "./build-purgatory.ts";

const TEMP =
  platform === "linux"
    ? path.join(homedir(), ".cache", "purgatory-tests")
    : tmpdir();

// WARNING: Vite+ puts its own npm there, which installs itself again in every new home folder.
const PATH = (process.env.PATH ?? "")
  .split(path.delimiter)
  .filter((folder) => !/vite-plus/u.test(folder))
  .join(path.delimiter);

interface Ran {
  status: number | null;
  stderr: string;
  stdout: string;
}

export interface World {
  configure: (settings: string) => Promise<void>;
  env: Record<string, string> & { HOME: string; PATH: string };
  git: (...args: string[]) => Promise<string>;
  logs: string;
  purgatory: (...args: string[]) => Promise<Ran>;
  model: LLMock;
  notes: string;
  project: string;
  run: (program: string, args: string[]) => Promise<Ran>;
}

export const makeTemp = async () => {
  await mkdir(TEMP, { recursive: true });

  return await realpath(await mkdtemp(path.join(TEMP, "purgatory-e2e-")));
};

export const removeTemp = async (at: string) => {
  await rm(at, { force: true, maxRetries: 20, recursive: true });
};

export const serve = async (answer: RequestListener) => {
  const server = createServer(answer);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = address instanceof Object ? address.port : 0;

  return {
    stop: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
    url: `http://127.0.0.1:${port}`,
  };
};

const withWorld = async (use: (world: World) => Promise<void>) => {
  const at = await makeTemp();
  const home = path.join(at, "home");
  vi.stubEnv("HOME", home);
  const project = path.join(at, "project");
  await mkdir(home);
  await mkdir(project);
  const notes = path.join(project, "notes.txt");
  await writeFile(notes, "original\n");
  const model = new LLMock({ port: 0, responsesTools: "extended" });
  await model.start();

  const env = { HOME: home, PATH };

  const run = async (program: string, args: string[]) => {
    const child = spawn(program, args, {
      env,
      cwd: project,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const [stdout, stderr] = await Promise.all([
      text(child.stdout),
      text(child.stderr),
      once(child, "close"),
    ]);

    return { status: child.exitCode, stderr, stdout };
  };

  const purgatory = async (...args: string[]) => await run(PURGATORY, args);

  const git = async (...args: string[]) => {
    const who = ["-c", "user.name=a", "-c", "user.email=a@example.com"];
    const { status, stderr, stdout } = await run("git", [...who, ...args]);

    if (status !== 0) {
      throw new Error(stderr);
    }

    return stdout;
  };

  const configure = async (settings: string) => {
    await mkdir(path.join(home, ".purgatory"), { recursive: true });
    await writeFile(path.join(home, ".purgatory/purgatory.blood"), settings);
  };

  const logs = path.join(home, ".purgatory/logs");

  try {
    await use({
      configure,
      env,
      git,
      logs,
      purgatory,
      model,
      notes,
      project,
      run,
    });
  } finally {
    vi.unstubAllEnvs();
    await model.stop();
    await removeTemp(at);
  }
};

export const test = base.extend<{ world: World }>({
  // oxlint-disable-next-line no-empty-pattern -- Vitest reads the fixtures that a fixture needs from this pattern.
  world: async ({}, use) => {
    await withWorld(use);
  },
});
