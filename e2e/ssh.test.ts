import { randomBytes } from "node:crypto";
import {
  appendFile,
  chmod,
  mkdir,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import { expect, vi } from "vite-plus/test";

import { connectPurgatoryMcp } from "../packages/purgatory/src/mcp.ts";
import { PURGATORY } from "./build-purgatory.ts";
import { test } from "./world.ts";
import type { World } from "./world.ts";

const COMMIT = "git -c user.name=a -c user.email=a@example.com commit -q";

const withRemote = async ({ git, project, run }: World, slowly = "exec") => {
  const server = path.join(project, "../server.git");
  const ssh = path.join(project, "../ssh");
  await mkdir(server);
  await run("git", ["init", "-q", "--bare", "-b", "main", server]);
  await writeFile(
    ssh,
    `#!/bin/sh\nfor last; do :; done\n${slowly} sh -c "$last"\n`
  );
  await chmod(ssh, 0o755);
  await git("init", "-q", "-b", "main");
  await git("config", "--global", "core.sshCommand", ssh);
  await git("remote", "add", "origin", `git@example.com:${server}`);
  await git("add", ".");
  await git("commit", "-qm", "one");
  await git("push", "-q", "origin", "main");

  return async (...args: string[]) => await git("--git-dir", server, ...args);
};

test("git fetches with the user's SSH, and pushes only when it may", async ({
  world,
}) => {
  const { purgatory } = world;
  const onServer = await withRemote(world);

  const closed = await purgatory("run", "git", "ls-remote", "origin");

  expect(closed.status).not.toBe(0);

  const fetched = await purgatory(
    "run",
    "--auth",
    "ssh",
    "git",
    "ls-remote",
    "origin"
  );

  expect(fetched).toMatchObject({ status: 0 });
  expect(fetched.stdout).toContain("refs/heads/main");

  const pushed = await purgatory(
    "run",
    "--auth",
    "ssh",
    "git",
    "push",
    "origin",
    "HEAD:new"
  );

  expect(pushed.status).not.toBe(0);
  expect(pushed.stderr).toContain("git can fetch, but not push");
  await expect(onServer("branch", "--format=%(refname:short)")).resolves.toBe(
    "main\n"
  );
});

test("git in the sandbox knows the user's shortcut for a remote", async ({
  world,
}) => {
  const { git, purgatory, project } = world;
  await withRemote(world);
  const server = path.join(project, "../server.git");
  await git("config", "--global", "url.git@example.com:.insteadOf", "work:");
  await git("remote", "set-url", "origin", `work:${server}`);

  const fetched = await purgatory(
    "run",
    "--auth",
    "ssh",
    "git",
    "ls-remote",
    "origin"
  );

  expect(fetched).toMatchObject({ status: 0 });
  expect(fetched.stdout).toContain("refs/heads/main");
});

test("an SSH command that the project names is not used, and Purgatory says so", async ({
  world,
}) => {
  const { git, purgatory } = world;
  await withRemote(world);
  await git("config", "core.sshCommand", "own-ssh -v");

  const { status, stderr } = await purgatory(
    "run",
    "--auth",
    "ssh",
    "git",
    "ls-remote",
    "origin"
  );

  expect(status).toBe(0);
  expect(stderr).toContain("doesn't use the project's own core.sshCommand");
  expect(stderr).toContain(
    "GIT_SSH_COMMAND='own-ssh -v' purgatory run --auth ssh"
  );
});

test("remotes that git can't read are not taken for none", async ({
  world,
}) => {
  const { purgatory, project } = world;
  await withRemote(world);
  await appendFile(path.join(project, ".git/config"), "[broken\n");

  const { status, stderr } = await purgatory("run", "--auth", "ssh", "true");

  expect(status).toBe(125);
  expect(stderr).toContain("git can't read them");
  expect(stderr).toContain("config");
  expect(stderr).not.toContain("no remote with SSH");
});

test("a push arrives whole when the server reads slowly", async ({ world }) => {
  const { purgatory, project } = world;
  const onServer = await withRemote(world, "{ sleep 1; cat; } |");
  await writeFile(path.join(project, "new"), randomBytes(100_000));

  const pushed = await purgatory(
    "run",
    "--auth",
    "ssh-push",
    "sh",
    "-c",
    `git add new; ${COMMIT} -m two; git push origin HEAD:new`
  );

  expect(pushed).toMatchObject({ status: 0 });
  await expect(onServer("cat-file", "-s", "new:new")).resolves.toBe("100000\n");
});

test("git reaches no other repository with the user's SSH", async ({
  world,
}) => {
  const { purgatory, project, run } = world;
  await withRemote(world);
  const other = path.join(project, "../other.git");
  await run("git", ["init", "-q", "--bare", other]);

  const ran = await purgatory(
    "run",
    "--auth",
    "ssh-push",
    "git",
    "ls-remote",
    `git@example.com:${other}`
  );

  expect(ran.status).not.toBe(0);
  expect(ran.stderr).toContain(
    "only the SSH remotes that the project itself has"
  );
});

test("a sandbox pushes new branches, and changes no others", async ({
  world,
}) => {
  const { logs, purgatory } = world;
  const onServer = await withRemote(world);

  const push = async (id: string, script: string) =>
    await purgatory("exec", id, "--auth", "ssh-push", "sh", "-c", script);

  const first = await purgatory(
    "run",
    "--auth",
    "ssh-push",
    "sh",
    "-c",
    `echo 2 > new; git add new; ${COMMIT} -m two; git push origin HEAD:new`
  );

  const id = /Sandbox (?<id>\w+)/u.exec(first.stderr)?.groups?.id ?? "";

  expect(first).toMatchObject({ status: 0 });

  const again = await push(
    id,
    `${COMMIT} --amend -m three; git push --force origin HEAD:new`
  );

  expect(again).toMatchObject({ status: 0 });
  await expect(onServer("log", "--format=%s", "new")).resolves.toBe(
    "three\none\n"
  );

  const refused = await Promise.all(
    [
      "HEAD:main",
      "--force HEAD:main",
      ":new",
      ":main",
      "HEAD:refs/tags/v1",
    ].map(async (what) => {
      const [option, ref] = what.startsWith("--")
        ? what.split(" ")
        : ["", what];

      return await push(id, `git push ${option} origin ${ref}`);
    })
  );

  for (const { status, stderr } of refused) {
    expect(status).not.toBe(0);
    expect(stderr).toContain("purgatory: ");
  }

  await expect(
    onServer("for-each-ref", "--format=%(refname) %(subject)")
  ).resolves.toBe("refs/heads/main one\nrefs/heads/new three\n");

  await push(
    id,
    "for i in $(seq 30); do git ls-remote ssh://nowhere$i/x; done"
  );
  const files = await readdir(logs);

  const lines = await Promise.all(
    files.map(async (file) => await readFile(path.join(logs, file), "utf-8"))
  );

  expect(lines.join("")).toMatch(
    /"event":"ssh".*git-receive-pack.*"refused":false/u
  );
  expect(lines.join("").match(/nowhere\d/gu)).toHaveLength(20);
});

test("MCP keeps the SSH agent socket on the host when lending SSH", async ({
  world,
}) => {
  await withRemote(world);
  const helper = path.join(world.project, "../ssh");
  const onlyWithSocket = path.join(world.project, "../socket-check");

  await writeFile(
    onlyWithSocket,
    `#!/bin/sh
[ "$SSH_AUTH_SOCK" = /mock/socket ] || exit 14
exec "${helper}" "$@"
`
  );
  await chmod(onlyWithSocket, 0o755);
  vi.stubEnv("SSH_AUTH_SOCK", "/mock/socket");
  vi.stubEnv("GIT_SSH_COMMAND", onlyWithSocket);

  await using client = await connectPurgatoryMcp({
    project: world.project,
    auth: ["ssh"],
    purgatory: PURGATORY,
  });

  const result = await client.call("run", {
    command: 'test -z "$SSH_AUTH_SOCK" && git ls-remote origin',
  });

  expect(result.isError).toBeFalsy();
  expect(JSON.stringify(result.content)).toContain("refs/heads/main");
});
