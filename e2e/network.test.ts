import { expect } from "vite-plus/test";

import { createSandbox } from "../packages/purgatory/src/index.ts";
import type { HostGroup, Login } from "../packages/purgatory/src/index.ts";
import { PURGATORY } from "./build-purgatory.ts";
import { callFor, connect } from "./mcp/client.ts";
import { test } from "./world.ts";

const ASK =
  'for host in "$@"; do curl -s -o /dev/null -w "$host %{http_connect}\\n" "https://$host/"; done; true';

const asking = (...hosts: string[]) => ["sh", "-c", ASK, "sh", ...hosts];

const refusedIn = (output: string) =>
  output
    .split("\n")
    .filter((line) => line.endsWith(" 403"))
    .map((line) => line.replace(" 403", ""));

test("an allowed host counts for one command, and not for the next", async ({
  world: { purgatory },
}) => {
  const { stdout } = await purgatory("create");
  const id = stdout.trim();
  const hosts = ["one.example", "two.example"];

  const first = await purgatory(
    "exec",
    id,
    "--allow",
    "one.example",
    "--",
    ...asking(...hosts)
  );

  const next = await purgatory("exec", id, "--", ...asking(...hosts));

  expect(refusedIn(first.stdout)).toStrictEqual(["two.example"]);
  expect(first.stderr).not.toContain("Blocked one.example");
  expect(refusedIn(next.stdout)).toStrictEqual(hosts);
});

test("commands that run at once in one sandbox keep their hosts apart", async ({
  world: { purgatory },
}) => {
  const { stdout } = await purgatory("create");
  const id = stdout.trim();
  const hosts = ["one.example", "two.example"];

  const meeting = (own: string, other: string) => [
    "sh",
    "-c",
    `touch ${own}; for i in $(seq 200); do [ -e ${other} ] && break; sleep 0.05; done; [ -e ${other} ] || exit 1; ${ASK}; touch ${own}-done; for i in $(seq 200); do [ -e ${other}-done ] && exit 0; sleep 0.05; done; exit 1`,
    "sh",
    ...hosts,
  ];

  const [one, two] = await Promise.all([
    purgatory("exec", id, "--allow", "one.example", "--", ...meeting("a", "b")),
    purgatory("exec", id, "--allow", "two.example", "--", ...meeting("b", "a")),
  ]);

  expect([one.status, two.status]).toStrictEqual([0, 0]);
  expect(refusedIn(one.stdout)).toStrictEqual(["two.example"]);
  expect(refusedIn(two.stdout)).toStrictEqual(["one.example"]);
});

test("every interface names a blocked host, and the narrowest way to allow it", async ({
  world,
}) => {
  const { project, purgatory } = world;
  const advice = "--allow npm";
  const host = "registry.npmjs.org";
  const { stdout } = await purgatory("create");
  const id = stdout.trim();

  const ran = await purgatory("exec", id, "--", ...asking(host));

  expect(ran.status).toBe(0);
  expect(ran.stderr).toContain(
    `purgatory: Blocked ${host}.\n   fix: To allow it: ${advice}\n`
  );

  const story = await purgatory("logs", id);

  expect(story.stdout).toContain(`Blocked ${host}. To allow it: ${advice}`);

  const sandbox = await createSandbox({ purgatory: PURGATORY, project });
  const result = await sandbox.run(["sh", "-c", ASK, "sh", host]);

  expect(result.stderr).toContain(`Blocked ${host}.`);
  expect(result.stderr).toContain(advice);

  const client = await connect(world, "auto");

  const answer = await callFor(client, "run", {
    command: `curl -s https://${host}/; true`,
  });

  const log = await callFor(client, "logs");
  await client.close();

  for (const said of [answer, log]) {
    expect(said).toContain(`Blocked ${host}.`);
    expect(said).toContain(advice);
  }
});

test("every interface says that an allowed host can't be reached, and that http:// doesn't work", async ({
  world,
}) => {
  const { project, purgatory } = world;
  const { stdout } = await purgatory("create", "--log");
  const id = stdout.trim();

  const ask =
    "curl -s https://gone.example/; curl -s http://plain.example/; true";

  const allow = ["--allow", "gone.example"];

  const ran = await purgatory("exec", id, ...allow, "sh", "-c", ask);
  const story = await purgatory("logs", id);
  const sandbox = await createSandbox({ purgatory: PURGATORY, project });

  const result = await sandbox.run(["sh", "-c", ask], {
    allow: ["gone.example"],
  });

  const client = await connect(world, "auto", ...allow);
  const answer = await callFor(client, "run", { command: ask });
  await client.close();

  expect([ran.status, result.exitCode]).toStrictEqual([0, 0]);

  for (const said of [ran.stderr, story.stdout, result.stderr, answer]) {
    expect(said).toContain("gone.example can't be reached");
    expect(said).toContain("so it blocked http://plain.example");
    expect(said).not.toContain("--allow");
  }
});

test("a blocked host doesn't change how the command ends, or what it wrote", async ({
  world: { purgatory },
}) => {
  const { stdout } = await purgatory("create");
  const id = stdout.trim();
  const ask = "curl -s https://one.example/; echo kept > kept.txt";

  for (const status of [0, 7]) {
    // oxlint-disable-next-line no-await-in-loop
    const ran = await purgatory(
      "exec",
      id,
      "sh",
      "-c",
      `${ask}; exit ${status}`
    );

    expect(ran.status).toBe(status);
    expect(ran.stderr).toContain("Blocked one.example.");
  }

  const diff = await purgatory("diff", id);

  expect(diff.stdout).toContain("+kept");
});

test("an app allows hosts for a sandbox, and more of them for one command", async ({
  world: { project },
}) => {
  const sandbox = await createSandbox({
    allow: ["always.example"],
    purgatory: PURGATORY,
    project,
  });

  const command = [
    "sh",
    "-c",
    ASK,
    "sh",
    "always.example",
    "once.example",
  ] as const;

  const more = await sandbox.run(command, { allow: ["once.example"] });
  const usual = await sandbox.run(command);

  expect(refusedIn(more.stdout)).toStrictEqual([]);
  expect(refusedIn(usual.stdout)).toStrictEqual(["once.example"]);
});

test("only who starts the MCP server allows hosts, and not the agent", async ({
  world,
}) => {
  const client = await connect(world, "auto", "--allow", "one.example");

  const ask =
    'for host in one two; do curl -s -o /dev/null -w "$host.example %{http_connect};" https://$host.example/; done; true';

  const ran = await callFor(client, "run", { command: ask });

  expect(ran).not.toContain("one.example 403");
  expect(ran).toContain("two.example 403");

  const wished = await callFor(client, "run", {
    allow: ["two.example"],
    command: ask,
  });

  expect(wished).toContain('"isError":true');
  expect(wished).not.toContain("403");

  const { tools } = await client.listTools();
  await client.close();

  const inputs = tools.flatMap((tool) =>
    Object.keys(tool.inputSchema.properties ?? {})
  );

  for (const access of ["allow", "auth", "env", "listen"]) {
    expect(inputs).not.toContain(access);
  }
});

test("the types know every group and login that the command line knows", async ({
  world: { purgatory },
}) => {
  const groups: Record<Exclude<HostGroup, "internet">, true> = {
    claude: true,
    codex: true,
    github: true,
    go: true,
    npm: true,
    python: true,
    rust: true,
  };

  const logins: Record<Login, true> = {
    "ssh-push": true,
    codex: true,
    ssh: true,
  };

  const group = await purgatory("run", "--allow", "nothing", "true");
  const login = await purgatory("run", "--auth", "nothing", "true");

  const known = /a group \((?<names>[^)]+)\), internet/u.exec(group.stderr);

  expect(known?.groups?.names?.split(", ").toSorted()).toStrictEqual(
    Object.keys(groups).toSorted()
  );
  expect(
    /only knows (?<names>[^.]+)\./u
      .exec(login.stderr)
      ?.groups?.names?.split(/, | and /u)
      .toSorted()
  ).toStrictEqual(Object.keys(logins).toSorted());
});
