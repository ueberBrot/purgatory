import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const { PURGATORY_TESTED_VM = path.join(homedir(), ".purgatory/vm") } =
  process.env;

export const canHaveMachines =
  process.platform === "darwin" && process.arch === "arm64";

export const hasMachines =
  process.platform === "darwin" &&
  existsSync(path.join(PURGATORY_TESTED_VM, "debian-13-1.raw"));

const agents = path.join(PURGATORY_TESTED_VM, "agents");

export const isInMachines = (agent: string) =>
  hasMachines &&
  existsSync(agents) &&
  readdirSync(agents).some((name) => name.startsWith(`${agent}-`));

export const cloneParts = async (purgatory: string) => {
  await mkdir(purgatory, { mode: 0o700, recursive: true });

  execFileSync("/bin/cp", [
    "-c",
    "-R",
    PURGATORY_TESTED_VM,
    path.join(purgatory, "vm"),
  ]);
};
