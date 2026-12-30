import { realpath } from "node:fs/promises";

import {
  Connection,
  localDaemon,
  RemoteExecutionEnv,
} from "@earendil-works/pi-env";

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
  "keys" | "logOutput" | "vm"
> {
  /** As for `createSandbox`, but each key comes from `process.env` or from `purgatory key set`. */
  keys?: readonly (
    | KnownKeyName
    | Omit<KnownKey, "value">
    | Omit<OtherKey, "value">
  )[];
  /** The id of the sandbox to go on with. Without one, there is a new one. */
  sandbox?: string;
}

export interface PurgatoryEnv {
  /** Stops what still runs. The sandbox stays, so that you can read and accept its changes. */
  close: () => Promise<void>;
  /** The environment for Pi Durable. */
  env: RemoteExecutionEnv;
  /** The sandbox that Pi works in. */
  sandbox: Sandbox;
}

/**
 * An environment for Pi Durable in a Purgatory sandbox. Pi's own daemon runs in there and does everything that Pi's tools
 * ask for, so files are as limited as commands are.
 */
export const purgatoryEnv = async (options: PurgatoryEnvOptions) => {
  // WARNING: This can fail, and after `createSandbox` nobody would get to know the new sandbox.
  const daemon = await realpath(localDaemon());

  const sandbox =
    options.sandbox === undefined
      ? await createSandbox(options)
      : await openSandbox(options.sandbox, options);

  const { args, program } = execCall(
    { ...options, env: {} },
    sandbox.id,
    [seenFromInside(sandbox, daemon)],
    // WARNING: The daemon answers on its output, with everything that Pi reads.
    { logOutput: false }
  );

  const connection = new Connection({ command: [program, ...args] });

  const environment: PurgatoryEnv = {
    close: async () => {
      await connection.close();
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
