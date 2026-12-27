import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";

interface Result {
  measurements: { time_wall_clock: { value: number } }[];
  name: string;
}

const IMAGE = "node:24-slim";
const OPEN = "/usr/bin/sandbox-exec -p '(version 1)(allow default)'";

const root = path.join(import.meta.dirname, "..");
const purgatory = path.join(root, "purgatory");
const temp = realpathSync(mkdtempSync(path.join(tmpdir(), "purgatory-bench-")));
const home = path.join(temp, "home");
const small = path.join(temp, "small");
const large = path.join(temp, "large");

const run = (program: string, args: string[], cwd = small) =>
  execFileSync(program, args, {
    cwd,
    encoding: "utf-8",
    env: { ...process.env, HOME: home },
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();

const isReport = (value: unknown): value is { results: Result[] } =>
  value instanceof Object && "results" in value && Array.isArray(value.results);

const APOSTROPHE = String.raw`'\''`;

const quoted = (text: string) => `'${text.replaceAll("'", APOSTROPHE)}'`;

const medianOf = (sorted: number[]) => {
  const middle = Math.floor(sorted.length / 2);
  const [below = 0, above = 0] = sorted.slice(middle - 1, middle + 1);

  return sorted.length % 2 === 0 ? (below + above) / 2 : above;
};

const inMs = (seconds = 0) => `${(seconds * 1000).toFixed(1).padStart(8)} ms`;

const compare = (
  title: string,
  runs: number,
  commands: [name: string, command: string][],
  cwd = small
) => {
  const file = path.join(temp, "report.json");

  const named = commands.flatMap(([name, command]) => ["-n", name, command]);

  const options = ["--shell=none", "--warmup=3", "--style=none"];

  console.log(`== ${title}`);
  run(
    "hyperfine",
    [...options, `--runs=${runs}`, `--export-json=${file}`, ...named],
    cwd
  );

  const report: unknown = JSON.parse(readFileSync(file, "utf-8"));

  if (!isReport(report)) {
    throw new Error("This needs hyperfine 2.");
  }

  for (const { measurements, name } of report.results) {
    const times = measurements
      .map((measured) => measured.time_wall_clock.value)
      .toSorted((a, b) => a - b);

    console.log(
      `${name.padEnd(28)} median ${inMs(medianOf(times))}  min ${inMs(times[0])}  max ${inMs(times.at(-1))}`
    );
  }
};

const fillLikeDependencies = () => {
  for (let folder = 0; folder < 6250; folder += 1) {
    const above = folder < 5625 ? "node_modules" : "src";
    const group = String(Math.floor(folder / 8));
    const at = path.join(large, above, group, String(folder % 8));
    mkdirSync(at, { recursive: true });

    for (let file = 0; file < 8; file += 1) {
      writeFileSync(path.join(at, String(file)), "x".repeat(2000));
    }
  }
};

let container = "";

// WARNING: Without this, Ctrl-C would leave the container and the files behind.
process.on("SIGINT", () => {
  process.exitCode = 130;
});

try {
  for (const folder of [home, small, large]) {
    mkdirSync(folder);
  }

  execFileSync("blood", ["build", "purgatory.main", "-o", purgatory], {
    cwd: root,
    stdio: ["ignore", "ignore", "inherit"],
  });
  copyFileSync(
    path.join(import.meta.dirname, "files.ts"),
    path.join(small, "files.ts")
  );
  fillLikeDependencies();

  const box = run(purgatory, ["create"]);
  const program = quoted(purgatory);
  const shared = ["--volume", `${small}:/work`];
  container = run("docker", [
    "run",
    "--rm",
    "--detach",
    ...shared,
    "--workdir=/work",
    IMAGE,
    "sleep",
    "3600",
  ]);

  compare("Start a command", 40, [
    ["bare", "/usr/bin/true"],
    ["sandbox-exec", `${OPEN} /usr/bin/true`],
    ["purgatory exec", `${program} exec ${box} -- /usr/bin/true`],
    [
      "purgatory exec --allow npm",
      `${program} exec ${box} --allow npm -- /usr/bin/true`,
    ],
    ["docker exec", `docker exec ${container} /bin/true`],
    [
      "docker run",
      `docker run --rm ${shared.map(quoted).join(" ")} ${IMAGE} /bin/true`,
    ],
  ]);

  // WARNING: The shared folder of Docker goes last, because it slows down whatever writes files after it.
  compare("Write, read and delete 5,000 files", 15, [
    ["bare", "node files.ts"],
    ["sandbox-exec", `${OPEN} node files.ts`],
    ["purgatory exec", `${program} exec ${box} -- node files.ts`],
    [
      "docker exec, own disk",
      `docker exec --workdir /tmp ${container} node /work/files.ts`,
    ],
    ["docker exec, shared folder", `docker exec ${container} node files.ts`],
  ]);

  compare(
    "Copy a project of 50,000 files",
    8,
    [["purgatory create", `${program} create`]],
    large
  );
} finally {
  if (container !== "") {
    run("docker", ["rm", "--force", container]);
  }

  rmSync(temp, { force: true, recursive: true });
}
