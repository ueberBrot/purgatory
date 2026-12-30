import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";

import { call, folderOf, holds, programOf, PurgatoryError } from "./call.ts";
import type { PurgatoryProject } from "./call.ts";

/** A coding agent that virtual machines can have, by the name of its program. */
export type MachineAgent = "claude" | "codex" | "pi";

export interface MachineWish extends PurgatoryProject {
  /** The coding agents to get for Linux, in the versions that the user has. By default none. */
  agents?: readonly MachineAgent[];
  /** Downloads libkrun even if Homebrew could install it. */
  withoutHomebrew?: boolean;
}

/** One file, or a group of packages, that the setup downloads. */
export interface MachineDownload {
  bytes: number;
  from: string;
  license: string;
  name: string;
  url: string;
  version?: string;
}

/** What virtual machines still need on this computer. It is plain data, so you can send it to the user and get it back. */
export interface MachinePlan extends Required<
  Pick<MachineWish, "agents" | "withoutHomebrew">
> {
  /** Stands for exactly this plan. */
  digest: string;
  /** About how much there is to download. */
  downloadBytes: number;
  downloads: MachineDownload[];
  /** What Homebrew runs to install libkrun, if the setup leaves that to it. */
  homebrew?: string;
  /** Whether nothing is missing. */
  isDone: boolean;
  /** Whether machines work now. Some of the `agents` can still be missing. */
  isReady: boolean;
  /** About how much disk space the setup needs. */
  roomBytes: number;
}

/** Another part than the coding agents. */
export type MachineBase = "kernel" | "library" | "node" | "system";

/** `waiting` means that another Purgatory is setting up machines. */
export type MachineStage =
  | "checking"
  | "downloading"
  | "installing"
  | "unpacking"
  | "waiting";

/** How far the setup is with one part. */
export interface MachineStep {
  /** In bytes, or in percent while something is `installing`. */
  done: number;
  /** All of it, or 0 when nobody knows. */
  of: number;
  part: MachineAgent | MachineBase;
  stage: MachineStage;
}

export interface MachineSetupOptions extends PurgatoryProject {
  /** Hears of each step, and about every 10 seconds while one takes long. */
  onProgress?: (step: MachineStep) => void;
  /** Stops the setup. The next one goes on from there. */
  signal?: AbortSignal;
}

interface Printed {
  digest: string;
  download_bytes: number;
  downloads: MachineDownload[];
  homebrew?: string;
  is_ready: boolean;
  room_bytes: number;
}

const isPlan = (value: unknown): value is Printed =>
  holds(value, [
    "digest",
    "download_bytes",
    "downloads",
    "is_ready",
    "room_bytes",
  ]);

const isStep = (value: unknown): value is MachineStep =>
  holds(value, ["done", "of", "part", "stage"]);

const wishOf = ({
  agents,
  withoutHomebrew,
}: Pick<MachinePlan, "agents" | "withoutHomebrew">) => [
  `--agents=${agents.join(",") || "none"}`,
  ...(withoutHomebrew ? ["--without-homebrew"] : []),
];

/** Tells what virtual machines still need. This downloads and changes nothing. */
export const planMachines = async (options: MachineWish = {}) => {
  const { agents = [], withoutHomebrew = false } = options;
  const wish = wishOf({ agents, withoutHomebrew });

  const said = await call(options, [
    "vm",
    "setup",
    "--plan",
    "--json",
    ...wish,
  ]);

  const printed: unknown = JSON.parse(said);

  if (!isPlan(printed)) {
    throw new PurgatoryError(
      "purgatory: `vm setup` answered something unknown",
      "unknown_answer"
    );
  }

  const { digest, downloads, homebrew } = printed;

  const plan: MachinePlan = {
    agents: [...agents],
    downloadBytes: printed.download_bytes,
    isDone: printed.is_ready && downloads.length === 0,
    isReady: printed.is_ready,
    roomBytes: printed.room_bytes,
    digest,
    downloads,
    withoutHomebrew,
  };

  if (homebrew !== undefined) {
    plan.homebrew = homebrew;
  }

  return plan;
};

/**
 * Gets what the plan names, once for this computer. Call it only after the user agreed to the plan. It rejects with the code
 * `not_agreed` when something else is missing by now.
 */
export const setUpMachines = async (
  plan: Pick<MachinePlan, "agents" | "digest" | "withoutHomebrew">,
  { onProgress, signal, ...options }: MachineSetupOptions = {}
) => {
  signal?.throwIfAborted();

  const child = spawn(
    programOf(options),
    [
      "vm",
      "setup",
      "--yes",
      "--json",
      `--digest=${plan.digest}`,
      ...wishOf(plan),
    ],
    { cwd: folderOf(options), stdio: ["ignore", "pipe", "pipe"] }
  );

  const closed = once(child, "close");
  let complaint = "";

  child.stderr.setEncoding("utf-8").on("data", (part: string) => {
    complaint += part;
  });

  createInterface({ input: child.stdout }).on("line", (line) => {
    const said: unknown = JSON.parse(line);

    if (isStep(said)) {
      onProgress?.(said);
    }
  });

  const stop = () => {
    child.kill();
  };

  signal?.addEventListener("abort", stop);

  try {
    await closed;
  } finally {
    signal?.removeEventListener("abort", stop);
  }

  if (child.exitCode !== 0) {
    signal?.throwIfAborted();
    throw new PurgatoryError(complaint);
  }
};
