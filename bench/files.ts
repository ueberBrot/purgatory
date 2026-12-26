import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";

for (let folder = 0; folder < 50; folder += 1) {
  mkdirSync(`bench-out/${folder}`, { recursive: true });

  for (let file = 0; file < 100; file += 1) {
    writeFileSync(`bench-out/${folder}/${file}`, "x".repeat(2000));
  }
}

let bytes = 0;

for (const folder of readdirSync("bench-out")) {
  for (const file of readdirSync(`bench-out/${folder}`)) {
    bytes +=
      statSync(`bench-out/${folder}/${file}`).size +
      readFileSync(`bench-out/${folder}/${file}`).length;
  }
}

rmSync("bench-out", { recursive: true });

if (bytes !== 50 * 100 * 4000) {
  process.exit(1);
}
