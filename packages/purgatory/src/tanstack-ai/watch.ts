import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdtempSync,
  opendirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from "node:fs";
import type { Dirent, FSWatcher } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { emitWarning, platform } from "node:process";

type OnChange = (type: "change" | "rename", name: string) => void;

interface Watched {
  hadNamesake: boolean;
  identity: string;
  inside: Set<string>;
  ownName: string;
  watcher: FSWatcher;
}

const OUT_OF_WATCHES = new Set(["EMFILE", "ENFILE", "ENOSPC"]);

const isOutOfWatches = (error: unknown): error is Error =>
  error instanceof Error &&
  "code" in error &&
  OUT_OF_WATCHES.has(String(error.code));

let watchedByAll = 0;

// WARNING: The user has only so many of them for all programs, and commands in several sandboxes could take them all.
const mostFolders = () => {
  const most = Number(
    readFileSync("/proc/sys/fs/inotify/max_user_watches", "utf-8")
  );

  return most / 2;
};

const { O_DIRECTORY, O_NOFOLLOW, O_RDONLY } = constants;

// WARNING: A command can put a link in the place of any folder on the way, and the names of other folders are none of its business.
const inFolder = (
  root: string,
  folder: string,
  work: (at: string, identity: string) => Dirent[]
) => {
  const fd = openSync(
    path.join(root, folder),
    // oxlint-disable-next-line no-bitwise -- This is how the system takes them.
    O_RDONLY | O_DIRECTORY | O_NOFOLLOW
  );

  try {
    const at = `/proc/self/fd/${fd}`;

    if (readlinkSync(at) !== path.join(root, folder)) {
      return [];
    }

    const { birthtimeNs, ino } = fstatSync(fd, { bigint: true });

    return work(at, `${ino} ${birthtimeNs}`);
  } finally {
    closeSync(fd);
  }
};

const folderOf = (name: string) => {
  const above = path.dirname(name);

  return above === "." ? "" : above;
};

const watchEachFolder = (given: string, onChange: OnChange) => {
  const root = realpathSync(given);
  const most = mostFolders();
  const folders = new Map<string, Watched>();
  let hasWarned = false;

  const leave = (folder: string) => {
    const watched = folders.get(folder);

    if (!watched) {
      return;
    }

    watched.watcher.close();
    watchedByAll -= 1;
    folders.delete(folder);
    folders.get(folderOf(folder))?.inside.delete(folder);

    for (const inside of watched.inside) {
      leave(inside);
    }
  };

  const warn = (message: string) => {
    if (!hasWarned) {
      hasWarned = true;
      emitWarning(`Purgatory can't tell every file that changes: ${message}`);
    }
  };

  // WARNING: Linux names a folder itself like something inside of it, such as after `chmod`.
  const isAboutItself = (folder: string, name: string) => {
    const watched = folders.get(folder);

    if (name !== watched?.ownName) {
      return false;
    }

    const { hadNamesake } = watched;
    watched.hadNamesake = existsSync(path.join(root, folder, name));

    return !hadNamesake && !watched.hadNamesake;
  };

  const enter = (folder: string, isNew: boolean) => {
    const watchThis = (at: string, identity: string) => {
      if (folders.get(folder)?.identity === identity) {
        return [];
      }

      leave(folder);

      if (watchedByAll >= most) {
        warn(`there are more than ${most} folders in all sandboxes`);

        return [];
      }

      const watcher = watch(at, (type, name) => {
        if (name === null || isAboutItself(folder, name)) {
          return;
        }

        const changed = path.join(folder, name);
        onChange(type, changed);
        enter(changed, true);
      });

      watcher.on("error", () => {
        leave(folder);
      });

      const ownName = path.basename(at);
      const hadNamesake = existsSync(path.join(at, ownName));
      const inside = new Set<string>();
      folders.set(folder, { hadNamesake, identity, inside, ownName, watcher });
      watchedByAll += 1;

      if (folder !== "") {
        folders.get(folderOf(folder))?.inside.add(folder);
      }

      return readdirSync(at, { withFileTypes: true });
    };

    try {
      for (const entry of inFolder(root, folder, watchThis)) {
        const below = path.join(folder, entry.name);

        if (isNew) {
          onChange("rename", below);
        }

        if (entry.isDirectory()) {
          enter(below, isNew);
        }
      }
    } catch (error) {
      leave(folder);

      if (isOutOfWatches(error)) {
        warn(error.message);
      } else if (folder === "") {
        throw error;
      }
    }
  };

  enter("", false);

  return () => {
    for (const folder of folders.keys()) {
      leave(folder);
    }
  };
};

const watchOnce = (root: string, recursive: boolean, onChange: OnChange) => {
  const watcher = watch(root, { recursive }, (type, name) => {
    if (name !== null) {
      onChange(type, name);
    }
  });

  watcher.on("error", () => {
    watcher.close();
  });

  return () => {
    watcher.close();
  };
};

const GIVES_UP_AFTER_MS = 5000;
const ASKS_EACH_MS = 10;

// WARNING: macOS listens only some time after `watch` returned, says nothing about it, and forgets what changed before. All watchers of an app share one stream, so a folder of our own tells when it listens. To close its watcher starts the stream again, so it stays as long as the other one.
const watchAndTell = (root: string, onChange: OnChange) => {
  const stopRoot = watchOnce(root, true, onChange);
  const own = realpathSync(mkdtempSync(path.join(tmpdir(), "purgatory-")));
  const { promise: listens, resolve } = Promise.withResolvers<unknown>();

  const asks = setInterval(() => {
    writeFileSync(path.join(own, "asks"), "");
  }, ASKS_EACH_MS);

  const done = () => {
    clearInterval(asks);
    clearTimeout(givesUp);
    rmSync(own, { force: true, recursive: true });
    resolve(null);
  };

  const givesUp = setTimeout(done, GIVES_UP_AFTER_MS);
  const stopOwn = watchOnce(own, false, done);

  return {
    listens,
    stop: () => {
      done();
      stopOwn();
      stopRoot();
    },
  };
};

const MOST_CHECKED = 2048;
const CHECK_AFTER_MS = 150;

// SAFETY: As in Blood's without_links, macOS refuses a link anywhere on the way, even if a command just replaced a folder.
const markAt = (at: string) => {
  try {
    const entry = lstatSync(`/.nofollow${at}`, { bigint: true });

    return {
      folder: entry.isDirectory(),
      mark: `${entry.ino} ${entry.ctimeNs} ${entry.size}`,
    };
  } catch {
    return null;
  }
};

const marksIn = (root: string, folder: boolean) => {
  const marks = new Map<string, string>();
  const todo = [""];
  let left = MOST_CHECKED;

  while (todo.length > 0) {
    const name = todo.pop() ?? "";
    const at = path.join(root, name);
    const entry = markAt(at);

    if (entry && (name !== "" || !folder)) {
      marks.set(name, entry.mark);
    }

    if (left >= 0 && folder && entry?.folder === true) {
      let opened;

      try {
        opened = opendirSync(`/.nofollow${at}`);
        let child = opened.readSync();

        while (child && left >= 0) {
          left -= 1;
          todo.push(path.join(name, child.name));
          child = opened.readSync();
        }
      } catch {
        // WARNING: A command can remove a folder or make it unreadable while we look.
      } finally {
        opened?.closeSync();
      }
    }
  }

  return { complete: left >= 0, marks };
};

// WARNING: macOS may deliver an edit seconds late, even after an agent has finished and its watcher has closed.
const watchOnMac = (root: string, folder: boolean, onChange: OnChange) => {
  let seen = marksIn(root, folder);

  if (!seen.complete) {
    return watchAndTell(root, onChange);
  }

  const check = () => {
    const before = seen.marks;
    seen = marksIn(root, folder);

    for (const [name, mark] of seen.marks) {
      const old = before.get(name);

      if (old !== mark) {
        onChange(old === undefined ? "rename" : "change", name);
      }
    }

    for (const [name, old] of before) {
      if (!seen.marks.has(name)) {
        // WARNING: On crossing the limit, some old names may have fallen outside the walk.
        const still = seen.complete ? null : markAt(path.join(root, name));

        if (still?.mark !== old) {
          onChange(still ? "change" : "rename", name);
        }
      }
    }

    if (!seen.complete) {
      seen.marks.clear();
    }
  };

  const stop = watchOnce(
    folder ? root : path.dirname(root),
    folder,
    (type, relative) => {
      if (!folder && relative !== path.basename(root)) {
        return;
      }

      const name = folder ? relative : "";

      const { marks } = seen;

      if (seen.complete && (marks.size < MOST_CHECKED || marks.has(name))) {
        const next = markAt(path.join(root, name));

        if (next?.mark === marks.get(name)) {
          return;
        }

        if (next) {
          marks.set(name, next.mark);
        } else {
          marks.delete(name);
        }
      }

      onChange(type, name);
    }
  );

  const later = () => {
    const start = performance.now();
    check();

    if (seen.complete) {
      timer = setTimeout(
        later,
        Math.max(CHECK_AFTER_MS, 50 * (performance.now() - start))
      );
    }
  };

  let timer = setTimeout(later, CHECK_AFTER_MS);

  return {
    listens: Promise.resolve(),
    stop: () => {
      clearTimeout(timer);
      stop();

      if (seen.complete) {
        check();
        seen.complete = false;
      }
    },
  };
};

/** Tells the names below `root` that change, all of them once `listens` is done. If `root` is a file, its name there is empty. */
export const watchTree = (root: string, onChange: OnChange) => {
  if (platform === "darwin") {
    const at = path.resolve(root);

    return watchOnMac(at, lstatSync(`/.nofollow${at}`).isDirectory(), onChange);
  }

  if (!statSync(root).isDirectory()) {
    const file = realpathSync(root);

    // WARNING: Editors put a new file in the place of the old one, and a watcher of the file itself stays with the old one.
    const stop = watchOnce(path.dirname(file), false, (type, name) => {
      if (name === path.basename(file)) {
        onChange(type, "");
      }
    });

    return { listens: Promise.resolve(), stop };
  }

  // WARNING: On Linux, `recursive` throws where nobody can catch it, such as when a command makes an unreadable folder.
  return { listens: Promise.resolve(), stop: watchEachFolder(root, onChange) };
};
