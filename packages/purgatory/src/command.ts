#!/usr/bin/env node
import { spawn } from "node:child_process";
import { constants } from "node:os";
import process from "node:process";

import { installedProgram } from "./program.ts";

const FAILED = 125;

const program = installedProgram();

if (program === null) {
  console.error(
    `purgatory: There is no program for ${process.platform} on ${process.arch} here.\n   fix: Purgatory runs on macOS on Apple silicon, and on Linux with glibc on ARM and x86. On these systems, install it again with optional dependencies.`
  );
  process.exit(FAILED);
}

for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // WARNING: A terminal sends Ctrl-C to the program, too, and an agent that gets it twice ends.
    if (signal !== "SIGINT" || !process.stdin.isTTY) {
      child.kill(signal);
    }
  });
}

const child = spawn(program, process.argv.slice(2), { stdio: "inherit" });

child.on("error", (error) => {
  console.error(`purgatory: ${error.message}`);
  process.exitCode = FAILED;
});

child.on("exit", (status, signal) => {
  process.exitCode =
    status ?? 128 + (signal === null ? 0 : constants.signals[signal]);
});
