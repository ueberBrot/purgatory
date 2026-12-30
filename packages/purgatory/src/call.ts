import { spawn } from "node:child_process";
import type { ChildProcess, ChildProcessByStdio } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import type { Readable, Writable } from "node:stream";

import { installedProgram } from "./program.ts";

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

/**
 * Why Purgatory refused something. These words never change, but new ones can come. The ones that an app can act on:
 *
 * - `project_changed`: the project changed after it was copied. Accept with `merge`, which keeps both sides.
 * - `conflict`: the project and the sandbox changed the same thing in ways that do not fit together.
 * - `review_outdated`: something changed after you read the changes. Read them again.
 * - `partly_accepted`: the project changed during the accept. Some changes arrived, and the others are still in the sandbox.
 * - `nothing_to_accept`: the sandbox did not change what you named, or has nothing for a branch.
 * - `unreviewed_commits`: a branch would include commits that the changes do not show.
 * - `not_for_branch`: this project or these commits cannot go into a branch. Accept them as files.
 * - `bad_branch`: Git does not take this name, or the branch is in use.
 * - `still_running`: a command is running in the sandbox, its virtual machine is on, or the setup of
 *   virtual machines is running.
 * - `unknown_sandbox`: it was accepted or discarded, or never existed.
 * - `ambiguous_sandbox`: several sandboxes begin with this id.
 * - `no_login`: a login or a key that a command should use is missing or too old.
 * - `cannot_copy`: Purgatory cannot copy this project.
 * - `sandbox_unavailable`: this machine lacks something that a sandbox needs.
 * - `vm_not_ready`: the parts for virtual machines are missing. `planMachines` tells which ones.
 * - `not_agreed`: nobody agreed to the downloads for virtual machines, or only to other ones. The command
 *   `purgatory uninstall --purge` also uses it.
 * - `setup_failed`: a part for virtual machines could not be downloaded or installed.
 * - `bad_settings`, `bad_log`, `no_log`: a file of Purgatory is missing or cannot be used.
 * - `git_failed`, `system_failed`: Git or the operating system refused something.
 * - `misuse`: an option is wrong.
 * - `stopped`: a signal ended Purgatory.
 * - `too_much_output`: a command wrote more than 128 MB.
 * - `unknown_answer`: this package does not understand this version of the program.
 */
export type PurgatoryErrorCode =
  | "ambiguous_sandbox"
  | "bad_branch"
  | "bad_log"
  | "bad_settings"
  | "cannot_copy"
  | "conflict"
  | "git_failed"
  | "misuse"
  | "no_log"
  | "no_login"
  | "not_agreed"
  | "not_for_branch"
  | "nothing_to_accept"
  | "partly_accepted"
  | "project_changed"
  | "review_outdated"
  | "sandbox_unavailable"
  | "setup_failed"
  | "still_running"
  | "stopped"
  | "system_failed"
  | "too_much_output"
  | "unknown_answer"
  | "unknown_sandbox"
  | "unreviewed_commits"
  | "vm_not_ready"
  | (string & Record<never, never>);

const CODE = /\n {3}code: (?<code>[a-z_]+)(?=\n {3}fix: (?<fix>.+))/su;
const FIX = /\n {3}fix: (?<fix>.+)/su;

/** What Purgatory says when it refuses something. */
export class PurgatoryError extends Error {
  /** Why, as a fixed word. Missing when Purgatory gave none, for example because it is an old version. */
  readonly code?: PurgatoryErrorCode;
  /** What to do about it, if Purgatory knows that. */
  readonly fix?: string;

  constructor(said: string, code?: PurgatoryErrorCode) {
    super(said.trim().replace(CODE, ""));
    const found = CODE.exec(said.trim())?.groups;
    this.name = "PurgatoryError";
    this.code = code ?? found?.code;
    this.fix = found?.fix ?? FIX.exec(this.message)?.groups?.fix;
  }
}

export const folderOf = ({ project = "." }: PurgatoryProject) =>
  path.resolve(project);

export const programOf = (options: PurgatoryProject) => {
  const { purgatory } = options;

  if (purgatory === undefined) {
    return installedProgram() ?? "purgatory";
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
          new PurgatoryError(
            "purgatory: the output is longer than 128 MB",
            "too_much_output"
          )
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
  args: readonly string[],
  env: Record<string, string> = {}
) => {
  const child = spawn(programOf(options), args, {
    cwd: folderOf(options),
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const { stderr, stdout } = await outputOf(child, once(child, "close"));

  if (child.exitCode !== 0) {
    throw new PurgatoryError(stderr);
  }

  return stdout.toString();
};
