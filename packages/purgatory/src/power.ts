import { call } from "./call.ts";
import { accessFor } from "./commands.ts";
import type { MachineAccess, SandboxOptions } from "./commands.ts";

/** Does nothing when the machine is on already and has all of this. It turns off by itself when this app ends. */
export const turnOn = async (
  options: SandboxOptions,
  id: string,
  more?: MachineAccess
) => {
  const { args, env } = accessFor({ ...options, env: {} }, more);

  await call(
    options,
    ["vm", "start", id, `--with=${process.pid}`, ...args],
    env
  );
};

export const turnOff = async (options: SandboxOptions, id: string) => {
  await call(options, ["vm", "stop", id]);
};
