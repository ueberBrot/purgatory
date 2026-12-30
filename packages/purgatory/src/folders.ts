import path from "node:path";

import { call, holds, PurgatoryError } from "./call.ts";
import type { PurgatoryProject } from "./call.ts";
import type { SandboxOptions } from "./commands.ts";

/** Where a sandbox is. */
export interface SandboxPlace {
  /** What names it in every `purgatory` command. */
  id: string;
  /** The folder with the copy. A command can put links in there that lead out of it. */
  path: string;
  /** The folder of the project that it is a copy of. */
  project: string;
}

interface Printed {
  id: string;
  original: string;
  project: string;
  vm?: string | null;
}

const isPrinted = (value: unknown): value is Printed =>
  holds(value, ["id", "original", "project"]);

const printedIn = (output: string) =>
  output.split("\n").flatMap((line) => {
    const parsed: unknown = line === "" ? undefined : JSON.parse(line);

    return isPrinted(parsed) ? [parsed] : [];
  });

const placesIn = (output: string) =>
  printedIn(output).map(({ id, original, project }) => {
    const place: SandboxPlace = { id, path: project, project: original };

    return place;
  });

/** Tells where all sandboxes are, those of other projects too. */
export const listSandboxes = async (options: PurgatoryProject = {}) =>
  placesIn(await call(options, ["list", "--json"]));

/** `on` or `off` for a sandbox with a virtual machine, and nothing for another one. */
export const powerOf = async (options: PurgatoryProject, id: string) => {
  const all = printedIn(await call(options, ["list", "--json"]));

  return all.find((printed) => printed.id === id)?.vm ?? undefined;
};

export const findPlace = async (options: PurgatoryProject, id: string) => {
  const all = await listSandboxes(options);

  const [found, other] = all.filter(
    (place) => id !== "" && place.id.startsWith(id)
  );

  if (other !== undefined) {
    throw new PurgatoryError(
      `purgatory: several sandboxes begin with ${id}`,
      "ambiguous_sandbox"
    );
  }

  return found;
};

export const requirePlace = async (options: PurgatoryProject, id: string) => {
  const place = await findPlace(options, id);

  if (place === undefined) {
    throw new PurgatoryError(
      `purgatory: there is no sandbox ${id}`,
      "unknown_sandbox"
    );
  }

  return place;
};

export const newSandboxArguments = ({ log, logOutput, vm }: SandboxOptions) => [
  ...(vm === true ? ["--vm"] : []),
  ...(log === undefined ? [] : [log ? "--log" : "--no-log"]),
  ...(logOutput === undefined
    ? []
    : [logOutput ? "--log-output" : "--no-log-output"]),
];

export const makePlace = async (options: SandboxOptions) => {
  const [place] = placesIn(
    await call(options, ["create", "--json", ...newSandboxArguments(options)])
  );

  if (place === undefined) {
    throw new PurgatoryError(
      "purgatory: `create` answered something unknown",
      "unknown_answer"
    );
  }

  return place;
};

export const discardPlace = async (options: PurgatoryProject, id: string) => {
  const place = await findPlace(options, id);

  if (place !== undefined) {
    await call(options, ["discard", place.id]);
  }
};

export const isOutside = (relative: string) =>
  relative === ".." || relative.startsWith("../");

export const seenFromInside = (place: SandboxPlace, file: string) => {
  const inProject = path.relative(place.project, file);

  return isOutside(inProject) ? file : path.join(place.path, inProject);
};
