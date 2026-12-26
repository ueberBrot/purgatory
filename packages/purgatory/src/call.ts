import { spawn } from "node:child_process";
import type { ChildProcess, ChildProcessByStdio } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import type { Readable, Writable } from "node:stream";

import { anyProgram } from "./program.ts";

/** Which Purgatory to ask, and about which project. */
export interface PurgatoryProject {
  /**
   * The Purgatory program: a name in `PATH`, or a path, which can be relative to `project`. By default the one that came with
   * this package, or else the one in `PATH`.
   */
  purgatory?: string;
  /** The folder of the project that a sandbox gets a copy of. By default the folder that your app runs in. */
  project?: string;
}

/** What Purgatory says when it refuses something. */
export class PurgatoryError extends Error {
  /** What to do about it, if Purgatory knows that. */
  readonly fix?: string;

  constructor(said: string) {
    super(said.trim());
    this.name = "PurgatoryError";
    this.fix = /\n {3}fix: (?<fix>.+)/su.exec(this.message)?.groups?.fix;
  }
}

export const folderOf = ({ project = "." }: PurgatoryProject) =>
  path.resolve(project);

export const programOf = (options: PurgatoryProject) => {
  const { purgatory } = options;

  if (purgatory === undefined) {
    return anyProgram();
  }

  return purgatory.includes("/")
    ? path.resolve(folderOf(options), purgatory)
    : purgatory;
};

export const untilEnded = async (child: ChildProcess) => {
  const { promise, resolve } = Promise.withResolvers<null>();

  child.once("exit", () => {
    resolve(null);
  });

  if (child.exitCode === null && child.signalCode === null) {
    await promise;
  }
};

export const holds = (
  value: unknown,
  names: readonly string[]
): value is object =>
  value instanceof Object && names.every((name) => name in value);

const LONGEST_OUTPUT = 134_217_728;

export const outputOf = async (
  child: ChildProcessByStdio<Writable | null, Readable, Readable>,
  ended: Promise<unknown>
) => {
  const { promise: tooLong, reject } = Promise.withResolvers<never>();
  let length = 0;

  const collect = (stream: Readable) => {
    const chunks: Buffer[] = [];

    stream.on("data", (chunk: Buffer) => {
      length += chunk.length;

      if (length <= LONGEST_OUTPUT) {
        chunks.push(chunk);
      } else {
        child.kill();
        reject(
          new PurgatoryError("purgatory: the output is longer than 128 MB")
        );
      }
    });

    return chunks;
  };

  const stdout = collect(child.stdout);
  const stderr = collect(child.stderr);
  await Promise.race([ended, tooLong]);

  return {
    stderr: Buffer.concat(stderr).toString(),
    stdout: Buffer.concat(stdout),
  };
};

export const call = async (
  options: PurgatoryProject,
  args: readonly string[]
) => {
  const child = spawn(programOf(options), args, {
    cwd: folderOf(options),
    stdio: ["ignore", "pipe", "pipe"],
  });

  const { stderr, stdout } = await outputOf(child, once(child, "close"));

  if (child.exitCode !== 0) {
    throw new PurgatoryError(stderr);
  }

  return stdout.toString();
};
