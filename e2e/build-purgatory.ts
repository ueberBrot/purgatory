import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const { PURGATORY_TESTED_PROGRAM } = process.env;

export const PURGATORY =
  PURGATORY_TESTED_PROGRAM ??
  path.join(root, "node_modules/.cache/purgatory/purgatory");

export default function buildPurgatory() {
  if (PURGATORY_TESTED_PROGRAM !== undefined) {
    return;
  }

  mkdirSync(path.dirname(PURGATORY), { recursive: true });
  execFileSync("blood", ["build", "purgatory.main", "-o", PURGATORY], {
    cwd: root,
    stdio: ["ignore", "ignore", "inherit"],
  });
}
