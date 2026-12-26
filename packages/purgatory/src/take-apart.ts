import type { ExecResult } from "@tanstack/ai-sandbox";

const LINE_OF_SIZES =
  /^(?<exitCode>\d{1,3}) +(?<out>\d{1,9}) +(?<error>\d{1,9})\n$/u;

// WARNING: Any command in the sandbox can write into the files that this comes from, so it stops at what makes no sense.
export const takeApart = (printed: Buffer) => {
  const ended: ExecResult[] = [];
  let at = 0;

  while (at < printed.length) {
    const from = printed.indexOf("\n", at) + 1;
    const sizes = LINE_OF_SIZES.exec(printed.toString("utf-8", at, from));

    const [exitCode = 0, out = 0, error = 0] = (sizes ?? [])
      .slice(1)
      .map(Number);

    at = from + out + error;

    if (sizes === null || at > printed.length) {
      return [];
    }

    ended.push({
      exitCode,
      stderr: printed.toString("utf-8", from + out, at),
      stdout: printed.toString("utf-8", from, from + out),
    });
  }

  return ended;
};
