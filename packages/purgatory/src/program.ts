import { createRequire } from "node:module";
import { arch, platform } from "node:process";

export const installedProgram = () => {
  try {
    return createRequire(import.meta.url).resolve(
      `@ueberbrot/purgatory-${platform}-${arch}/purgatory`
    );
  } catch {
    return null;
  }
};

export const anyProgram = () => installedProgram() ?? "purgatory";
