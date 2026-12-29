import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const VERSION = String.raw`\d+\.\d+\.\d+(?:-[\w.]+)?`;

const read = (file: string) => readFileSync(path.join(root, file), "utf-8");

const [, version = ""] =
  new RegExp(`"version": "(${VERSION})"`, "u").exec(read("package.json")) ?? [];

const put = (file: string, before: string) => {
  const places = new RegExp(`(${before}")${VERSION}(?=")`, "gu");
  const text = read(file);

  if (version === "" || !places.test(text)) {
    throw new Error(`There is no version in ${file}.`);
  }

  writeFileSync(path.join(root, file), text.replaceAll(places, `$1${version}`));
};

put("apps/cli/package.blood", String.raw`\n    version: `);

put("apps/cli/src/main.blood", "const VERSION: str = ");

for (const name of readdirSync(path.join(root, "packages"))) {
  put(
    `packages/${name}/package.json`,
    String.raw`"(?:version|@ueberbrot/purgatory-[\w-]+)": `
  );
}
