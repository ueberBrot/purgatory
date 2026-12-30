import path from "node:path";

import type { Command, SandboxPlace } from "@ueberbrot/purgatory";
import { Effect } from "effect";

import type { Sandbox } from "./sandbox.ts";

type Opened = Sandbox["Service"];

const LONGEST_ANSWER = 40_000;

// WARNING: A link counts as what it leads to. The x at the end keeps the shell from taking a line break off a name.
const READ = `
at=$(realpath -- "$1" 2> /dev/null && echo x) || { echo missing; exit; }
at=\${at%??}
case "$at" in "$(pwd -P)"/*) ;; *) echo outside; exit;; esac
if [ -d "$at" ]; then echo folder; exit; fi
if ! [ -e "$at" ]; then echo missing; exit; fi
if ! [ -f "$at" ]; then echo special; exit; fi
if [ "$(wc -c < "$at")" -gt 4000000 ]; then echo big; exit; fi
echo text
exec cat -- "$at"`;

const WRITE = `
if [ -d "$1" ]; then echo "It is a folder."; exit; fi
if [ -e "$1" ] && ! [ -f "$1" ]; then echo "It is no ordinary file."; exit; fi
{ mkdir -p -- "\${1%/*}" && cat > "$1"; } 2>&1
exit 0`;

const CHECK =
  'iconv -f UTF-8 -t UTF-8 "$1" > /dev/null 2>&1 && echo text; exit 0';

const PROBLEMS = new Map([
  ["big", "is larger than 4 MB."],
  ["folder", "is a folder, not a file."],
  ["missing", "does not exist in the sandbox."],
  ["outside", "is a link that leads out of the project."],
  ["special", "is no ordinary file."],
]);

// WARNING: A model often knows a file by its place in the real project.
const placeIn = (sandbox: SandboxPlace, file: string) => {
  const whole = path.resolve(sandbox.path, file);

  const top = [sandbox.path, sandbox.project].find((folder) =>
    whole.startsWith(`${folder}/`)
  );

  return top === undefined
    ? Effect.fail(
        `${file} is no file in the project. Give its path from the top of the project, such as src/index.ts.`
      )
    : Effect.succeed(path.relative(top, whole));
};

const script = (
  sandbox: Opened,
  body: string,
  place: string,
  input?: string
) => {
  const command: Command = [
    "/bin/sh",
    "-c",
    body,
    "sh",
    path.join(sandbox.path, place),
  ];

  const options = { logOutput: false };

  return sandbox
    .run(command, input === undefined ? options : { ...options, input })
    .pipe(
      Effect.mapError(({ message }) => message),
      Effect.flatMap(({ exitCode, stderr, stdout }) =>
        exitCode === 0 ? Effect.succeed(stdout) : Effect.fail(stderr.trim())
      )
    );
};

const textIn = Effect.fnUntraced(function* textIn(
  sandbox: Opened,
  place: string
) {
  const answer = yield* script(sandbox, READ, place);
  const end = answer.indexOf("\n");
  const word = answer.slice(0, end);

  if (word !== "text") {
    return yield* Effect.fail(
      `${place} ${PROBLEMS.get(word) ?? "could not be read."}`
    );
  }

  const text = answer.slice(end + 1);

  // WARNING: What is no UTF-8 would not come back the same after an edit. It becomes this character, which a file can also have.
  const isDamaged =
    text.includes("\uFFFD") && (yield* script(sandbox, CHECK, place)) === "";

  if (isDamaged || text.includes("\0")) {
    return yield* Effect.fail(`${place} is not text in UTF-8.`);
  }

  return text;
});

const writeIn = Effect.fnUntraced(function* writeIn(
  sandbox: Opened,
  place: string,
  content: string
) {
  // WARNING: An interruption would leave half of the file.
  const problem = yield* Effect.uninterruptible(
    script(sandbox, WRITE, place, content)
  );

  if (problem !== "") {
    yield* Effect.fail(`${place} could not be written. ${problem.trim()}`);
  }
});

interface Portion {
  fromLine?: number;
  lines?: number;
}

const portionOf = (text: string, { fromLine: first = 1, lines }: Portion) => {
  if (text === "") {
    return "[The file is empty.]";
  }

  const all = text.split(/(?<=\n)/u);

  if (first > all.length) {
    return `[The file has only ${all.length} lines.]`;
  }

  let shown = "";
  let last = first - 1;
  const most = Math.min(all.length, last + (lines ?? all.length));

  while (last < most) {
    const line = all[last] ?? "";

    if (shown.length + line.length > LONGEST_ANSWER) {
      break;
    }

    shown += line;
    last += 1;
  }

  if (last < first) {
    const head = (all[last] ?? "").slice(0, LONGEST_ANSWER).toWellFormed();

    return `${head}\n[Line ${first} of ${all.length} goes on, but it is too long for one answer.]`;
  }

  return last === all.length
    ? shown
    : `${shown}[Lines ${first} to ${last} of ${all.length}. To read on, set fromLine to ${last + 1}.]`;
};

interface Replacement {
  newText: string;
  oldText: string;
  path: string;
}

const edited = (place: string, text: string, wish: Replacement) => {
  const { newText, oldText } = wish;

  if (oldText === "") {
    return Effect.fail(
      "oldText is empty. To write a whole file, use writeFile."
    );
  }

  const at = text.indexOf(oldText);

  if (at === -1) {
    return Effect.fail(
      `oldText is not in ${place}, so nothing changed. It has to match exactly, spaces and line ends included. Read the file first.`
    );
  }

  if (text.includes(oldText, at + 1)) {
    return Effect.fail(
      `oldText is in ${place} more than once, so nothing changed. Add lines around it, until only one place matches.`
    );
  }

  return Effect.succeed(
    text.slice(0, at) + newText + text.slice(at + oldText.length)
  );
};

export const read = Effect.fnUntraced(function* read(
  sandbox: Opened,
  { path: file, ...portion }: Portion & { path: string }
) {
  const place = yield* placeIn(sandbox, file);

  return portionOf(yield* textIn(sandbox, place), portion);
});

export const write = Effect.fnUntraced(function* write(
  sandbox: Opened,
  { content, path: file }: { content: string; path: string }
) {
  const place = yield* placeIn(sandbox, file);
  yield* writeIn(sandbox, place, content);

  return `Wrote ${place} in the sandbox.`;
});

export const edit = Effect.fnUntraced(function* edit(
  sandbox: Opened,
  wish: Replacement
) {
  const place = yield* placeIn(sandbox, wish.path);
  const text = yield* textIn(sandbox, place);
  yield* writeIn(sandbox, place, yield* edited(place, text, wish));

  return `Edited ${place} in the sandbox.`;
});
