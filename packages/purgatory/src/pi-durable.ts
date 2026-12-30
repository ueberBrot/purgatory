import { readFile, realpath } from "node:fs/promises";

import {
  Connection,
  localDaemon,
  packagedDaemon,
  RemoteExecutionEnv,
} from "@earendil-works/pi-env";

import { PurgatoryError } from "./call.ts";
import { execCall, forCommand } from "./commands.ts";
import type {
  KnownKey,
  KnownKeyName,
  OtherKey,
  SandboxOptions,
} from "./commands.ts";
import { seenFromInside } from "./folders.ts";
import { createSandbox, openSandbox } from "./sandbox.ts";
import type { Sandbox } from "./sandbox.ts";

/**
 * The log of a sandbox names only Pi's daemon and the hosts that were blocked. What Pi's tools do is in the storage of
 * Pi Durable.
 */
export interface PurgatoryEnvOptions extends Omit<
  SandboxOptions,
  "keys" | "logOutput"
> {
  /** As for `createSandbox`, but each key comes from `process.env` or from `purgatory key set`. */
  keys?: readonly (
    | KnownKeyName
    | Omit<KnownKey, "value">
    | Omit<OtherKey, "value">
  )[];
  /** The id of the sandbox to go on with. Without one, there is a new one. */
  sandbox?: string;
  /**
   * Gives a new sandbox a Linux virtual machine, which stays on until `close`. A sandbox that you go on with needs the same
   * value as before. It needs `setUpMachines` or `purgatory vm setup` once, or else rejects with the code `vm_not_ready`.
   */
  vm?: boolean;
}

export interface PurgatoryEnv {
  /** Stops what still runs, also the virtual machine. The sandbox stays, so that you can read and accept its changes. */
  close: () => Promise<void>;
  /** The environment for Pi Durable. */
  env: RemoteExecutionEnv;
  /** The sandbox that Pi works in. */
  sandbox: Sandbox;
}

// WARNING: Only what is in the sandbox's own folders is there in a machine, and the daemon can still run when this comes again.
const PUT_IN_HOME = `
at=$(mktemp "$HOME/.pi-env.XXXXXX") && cat > "$at" && chmod 700 "$at" && mv -f "$at" "$HOME/.pi-env" && printf %s "$HOME/.pi-env"`;

const putInMachine = async (sandbox: Sandbox, daemon: string) => {
  await sandbox.startMachine();
  const input = await readFile(daemon);
  const put = await sandbox.run(PUT_IN_HOME, { input, logOutput: false });

  if (put.exitCode !== 0) {
    throw new PurgatoryError(put.stderr);
  }

  return put.stdout;
};

/**
 * An environment for Pi Durable in a Purgatory sandbox. Pi's own daemon runs in there and does everything that Pi's tools
 * ask for, so files are as limited as commands are.
 */
export const purgatoryEnv = async (options: PurgatoryEnvOptions) => {
  // WARNING: This can fail, and after `createSandbox` nobody would get to know the new sandbox.
  const daemon = await realpath(
    options.vm === true
      ? packagedDaemon({ arch: "arm64", platform: "linux" })
      : localDaemon()
  );

  const sandbox =
    options.sandbox === undefined
      ? await createSandbox(options)
      : await openSandbox(options.sandbox, options);

  const daemonInside = async () => {
    if (options.vm !== true) {
      return seenFromInside(sandbox, daemon);
    }

    try {
      return await putInMachine(sandbox, daemon);
    } catch (error) {
      // WARNING: Another app can have the machine of a sandbox that was there before.
      if (options.sandbox === undefined) {
        await sandbox.discard();
      }

      throw error;
    }
  };

  const call = execCall(
    { ...options, env: {} },
    sandbox.id,
    [await daemonInside()],
    // WARNING: The daemon answers on its output, with everything that Pi reads.
    { logOutput: false }
  );

  const connection = new Connection({
    command: [call.program, ...call.args],
  });

  const environment: PurgatoryEnv = {
    close: async () => {
      await connection.close();

      if (options.vm === true) {
        await sandbox.stopMachine();
      }
    },
    env: new RemoteExecutionEnv({
      connection,
      cwd: sandbox.path,
      id: `purgatory:${sandbox.id}`,
      shellEnv: forCommand(options.env ?? {}),
      watch: { mode: "polling" },
    }),
    sandbox,
  };

  return environment;
};
