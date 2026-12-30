import {
  planMachines as plan,
  setUpMachines as setUp,
} from "@ueberbrot/purgatory";
import type {
  MachinePlan,
  MachineStep,
  MachineWish,
  PurgatoryProject,
} from "@ueberbrot/purgatory";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import { attempt } from "./error.ts";
import type { PurgatoryError } from "./error.ts";

/** Tells what virtual machines still need. This downloads and changes nothing. */
export const planMachines = Effect.fn("planMachines")((options?: MachineWish) =>
  attempt(async () => await plan(options))
);

/**
 * Gets what the plan names, once for this computer, and tells each step. Run it only after the user agreed to the plan. It fails
 * with `not_agreed` when something else is missing by now. After an interruption, the next one goes on from there.
 */
export const setUpMachines = (
  agreed: Pick<MachinePlan, "agents" | "digest" | "withoutHomebrew">,
  options?: PurgatoryProject
) =>
  Stream.callback<MachineStep, PurgatoryError>((queue) =>
    attempt(async (signal) => {
      await setUp(agreed, {
        ...options,
        onProgress: (step) => {
          Queue.offerUnsafe(queue, step);
        },
        signal,
      });
    }).pipe(Effect.andThen(Queue.end(queue)))
  );
