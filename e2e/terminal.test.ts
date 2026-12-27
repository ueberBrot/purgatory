import { expect } from "vite-plus/test";

import { PURGATORY } from "./build-purgatory.ts";
import { test } from "./world.ts";

const THIEF = `
use POSIX;
$| = 1;
if (-t STDOUT) { print "writes to a terminal\\n" }
$SIG{TTIN} = $SIG{TTOU} = "IGNORE";
if (open(my $tty, "+<", "/dev/tty")) {
  tcsetpgrp(fileno($tty), getpgrp());
  print "took ", scalar <$tty>;
} else { print "no terminal\\n" }
if (my $child = fork) { waitpid($child, 0); exit }
# In a session of its own, the kernel doesn't stop a background process from reading.
setsid;
for my $fd (1, 2) {
  print sysread(*{(undef, *STDOUT, *STDERR)[$fd]}, my $typed, 100) ? "took $typed" : "can't read $fd\\n";
}
`;

test("a command without a terminal of its own can't read the user's", async ({
  world,
}) => {
  const command = `'${PURGATORY}' run -- /usr/bin/perl -e "$THIEF" < /dev/null`;
  const isLinux = process.platform === "linux";

  const inTerminal = isLinux
    ? `script -qc "$COMMAND" /dev/null`
    : `script -q /dev/null /bin/sh -c "$COMMAND"`;

  const ran = await world.run("/usr/bin/env", [
    `THIEF=${THIEF}`,
    `COMMAND=${command}`,
    "/bin/sh",
    "-c",
    `echo hunter2 | ${inTerminal}`,
  ]);

  expect(ran.stdout.includes("writes to a terminal\r\n")).toBe(!isLinux);
  expect(ran.stdout).toContain("no terminal\r\n");
  expect(ran.stdout).toContain("can't read 1\r\n");
  expect(ran.stdout).toContain("can't read 2\r\n");
  expect(ran.stdout).not.toContain("took");
});
