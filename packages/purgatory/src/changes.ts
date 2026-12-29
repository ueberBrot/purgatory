import { call, holds, PurgatoryError } from "./call.ts";
import type { PurgatoryProject } from "./call.ts";

/** What commands did to one file, folder or link. */
export interface Change {
  change: "added" | "changed" | "deleted";
  /** What it is now, or what it was before it was deleted. */
  kind: "file" | "folder" | "link";
  /** What the patch doesn't tell, such as `mode 644 to 755`. */
  note?: string;
  /** Whether there is no patch, because the file is binary, longer than 4 MB, or in a folder such as `node_modules` and changed in the project too, or because all patches together would be longer than 16 MB. */
  notShown: boolean;
  /** The change in git's format. A folder has none. */
  patch?: string;
  /** Relative to the project. */
  path: string;
}

/** A commit that only the sandbox has. Only `accept` with `branch` brings it into the project. */
export interface Commit {
  /** What it changed, relative to the project. `changes` doesn't show a file that a later step took away again. */
  files: string[];
  hash: string;
  /** The branch, tag or stash where `accept` leaves it. Without one, its changes are among the others. */
  leftIn?: string;
  /** The first line of its message. */
  subject: string;
}

/** What there is to review in a sandbox. */
export interface Changes {
  changes: Change[];
  /** Empty when `historyUnknown` is true. */
  commits: Commit[];
  /** Stands for exactly these changes and commits. `accept` takes only what it stands for. */
  digest: string;
  /** Whether there may be commits, because Purgatory couldn't read the history of the sandbox, or it is longer than 20,000 commits. */
  historyUnknown: boolean;
  /** Written by a command, but never copied back, such as `.env`. */
  leftOut: string[];
  /** Whether a process outlived its command, and can still change the sandbox. On macOS, Purgatory tries to end it at each call. */
  leftovers: boolean;
  /** Changed in the project too, so `accept` needs `merge`. */
  needsMerge: string[];
  /** What `accept` refuses, because it doesn't fit what is in the project now. */
  refused: string[];
  sandbox: string;
}

/** How to accept: into the files of the project, or into a branch. */
export type AcceptOptions =
  | {
      /**
       * Brings the commits into this branch, with one more for what isn't committed. The files of the project stay as
       * they are. The branch has to be new, or not checked out anywhere.
       */
      branch: string;
      merge?: never;
      paths?: never;
    }
  | {
      branch?: never;
      /** Whether to keep both sides where the project changed since the copy. */
      merge?: boolean;
      /** Accepts only these files and folders, and keeps the sandbox with the other changes. */
      paths?: readonly string[];
    };

interface Printed {
  changes: (Omit<Change, "notShown"> & { not_shown?: boolean })[];
  commits: {
    files: string[];
    hash: string;
    left_in?: string;
    subject: string;
  }[];
  digest: string;
  history_unknown?: boolean;
  left_out: string[];
  leftovers?: boolean;
  needs_merge: string[];
  refused: string[];
  sandbox: string;
}

const isPrinted = (value: unknown): value is Printed =>
  holds(value, [
    "changes",
    "commits",
    "digest",
    "left_out",
    "needs_merge",
    "refused",
    "sandbox",
  ]);

export const readChanges = async (options: PurgatoryProject, id: string) => {
  const printed: unknown = JSON.parse(
    await call(options, ["diff", id, "--json"])
  );

  if (!isPrinted(printed)) {
    throw new PurgatoryError(
      "purgatory: `diff` answered something unknown",
      "unknown_answer"
    );
  }

  const changes: Changes = {
    changes: printed.changes.map(({ not_shown: notShown, ...change }) => ({
      ...change,
      notShown: notShown === true,
    })),
    commits: printed.commits.map(({ left_in: leftIn, ...commit }) =>
      leftIn === undefined ? commit : { ...commit, leftIn }
    ),
    digest: printed.digest,
    historyUnknown: printed.history_unknown === true,
    leftOut: printed.left_out,
    leftovers: printed.leftovers === true,
    needsMerge: printed.needs_merge,
    refused: printed.refused,
    sandbox: printed.sandbox,
  };

  return changes;
};

export const acceptChanges = async (
  options: PurgatoryProject,
  id: string,
  digest: string,
  { branch, merge = false, paths }: AcceptOptions
) => {
  if (paths !== undefined && paths.length === 0) {
    throw new PurgatoryError(
      "purgatory: paths names nothing. Leave it out to accept everything.",
      "misuse"
    );
  }

  await call(options, [
    "accept",
    id,
    `--digest=${digest}`,
    ...(branch === undefined ? [] : [`--branch=${branch}`]),
    ...(merge ? ["--merge"] : []),
    ...(paths === undefined ? [] : ["--", ...paths]),
  ]);
};
