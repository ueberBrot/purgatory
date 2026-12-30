import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { argv } from "node:process";

const SYSTEMS = {
  "purgatory-linux-arm64.tar.gz": "purgatory-linux-arm64",
  "purgatory-linux-x86_64.tar.gz": "purgatory-linux-x64",
  "purgatory-macos-arm64.tar.gz": "purgatory-darwin-arm64",
};

const LEGAL = ["LICENSE", "NOTICE", "licenses"];

const packages = path.join(import.meta.dirname, "../packages");
const [archives, to] = argv.slice(2);

if (archives === undefined || to === undefined) {
  throw new Error("Usage: vp run pack ARCHIVES TO");
}

const run = (program: string, args: string[], cwd = packages) => {
  execFileSync(program, args, { cwd, stdio: ["ignore", "ignore", "inherit"] });
};

const staged = mkdtempSync(path.join(tmpdir(), "purgatory-pack-"));

const pack = (name: string, archive?: string) => {
  const folder = path.join(staged, name);

  const manifest = readFileSync(
    path.join(packages, name, "package.json"),
    "utf-8"
  );

  mkdirSync(folder);
  // WARNING: The folders in `packages` stay private, because a package from there would have no program.
  writeFileSync(
    `${folder}/package.json`,
    manifest.replace('  "private": true,\n', "")
  );

  for (const file of LEGAL) {
    cpSync(path.join(packages, "..", file), `${folder}/${file}`, {
      recursive: true,
    });
  }

  if (archive === undefined) {
    cpSync(path.join(packages, name, "dist"), `${folder}/dist`, {
      recursive: true,
    });
    copyFileSync(path.join(packages, name, "README.md"), `${folder}/README.md`);
  } else {
    run("tar", ["-xzf", archive, "-C", folder, "purgatory"]);
  }

  run(
    "bun",
    ["pm", "pack", "--quiet", "--destination", path.resolve(to)],
    folder
  );
};

try {
  mkdirSync(to, { recursive: true });

  for (const name of ["purgatory", "purgatory-effect"]) {
    run("vp", ["pack"], path.join(packages, name));
    pack(name);
  }

  for (const [archive, name] of Object.entries(SYSTEMS)) {
    const at = path.resolve(archives, archive);

    if (existsSync(at)) {
      pack(name, at);
    }
  }

  console.log(readdirSync(to).join("\n"));
} finally {
  rmSync(staged, { force: true, recursive: true });
}
