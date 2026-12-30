import { call } from "./call.ts";
import { accessFor } from "./commands.ts";
import type { MachineAccess, SandboxOptions } from "./commands.ts";

const starts = new Map<string, Promise<unknown>>();

// WARNING: While a machine starts, Purgatory refuses a second start of it.
const afterOthers = async <Result>(
  id: string,
  start: () => Promise<Result>
) => {
  const before = starts.get(id);

  const own = (async () => {
    await before?.catch(() => null);

    return await start();
  })();

  starts.set(id, own);

  try {
    return await own;
  } finally {
    if (starts.get(id) === own) {
      starts.delete(id);
    }
  }
};

/** Does nothing when the machine is on already and has all of this. It turns off by itself when this app ends. */
export const turnOn = async (
  options: SandboxOptions,
  id: string,
  more?: MachineAccess
) => {
  const { args, env } = accessFor({ ...options, env: {} }, more);

  await afterOthers(
    id,
    async () =>
      await call(
        options,
        ["vm", "start", id, `--with=${process.pid}`, ...args],
        env
      )
  );
};

export const turnOff = async (options: SandboxOptions, id: string) => {
  await call(options, ["vm", "stop", id]);
};
