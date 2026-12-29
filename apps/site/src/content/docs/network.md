---
title: Allow hosts, ports, and logins
description: Allow the hosts, ports, logins, and variables a command needs.
---

A command cannot reach any host or local port until you allow it. After the command ends, Purgatory names each host that it blocked:

```text
purgatory: Blocked registry.npmjs.org.
   fix: To allow it: --allow npm
```

## Hosts

To allow more than one host, repeat `--allow`:

| `--allow` | What the command can reach |
| --- | --- |
| `example.com`, `*.example.com` | This host, or all hosts under it |
| `npm`, `python`, `rust`, `go` | The package registry of this language |
| `claude`, `codex`, `github` | The hosts of this service |
| `internet` | All public hosts |
| `localhost:3000` | This port on your machine |
| `localhost` | On macOS, all ports on your machine, such as those of your databases |

[allowlist.blood](https://github.com/ueberBrot/purgatory/blob/main/packages/gateway/allowlist.blood) lists the hosts of each group. You cannot allow IP addresses.

These options apply to one command only. If you run another command with `purgatory exec`, pass them again.

A command can send any data that it can read to any host that you allow. Allow only the hosts that it needs.

### If an allowed host does not work

If an allowed host does not answer, Purgatory tells you after the command ends:

```text
purgatory: example.com can't be reached: it doesn't answer.
   fix: Check your network, and that the host is up.
```

- Use `https://`. Plain `http://` does not work.
- Make sure that the program uses the variable `HTTPS_PROXY`. curl, git, npm, and the `fetch` of Node.js do.
- For a host behind a VPN, allow its exact name. A wildcard or `internet` does not include it.
- If a program on macOS reports a certificate error, add `--macos-certificates`. With this option, macOS also fetches URLs that certificates name. These requests go around the sandbox and your allowed hosts.

## Dev servers

To open a dev server from the sandbox in your browser, let the command listen on its port:

```sh
purgatory run --listen 3000 npm run dev
```

On Linux, each command has its own localhost, so tests that start servers work without options. On macOS, the command shares your localhost, and such tests need `--allow localhost`. If a server on macOS listens on all addresses, other devices on your network can reach it.

## Git with SSH

With `--auth ssh`, git can fetch from the SSH remotes of your project. Your keys stay outside the sandbox:

```sh
purgatory run --auth ssh git fetch
```

In the sandbox, `ssh` cannot ask you for a passphrase or about a new host. If your key has a passphrase, add the key to your SSH agent first. If the host is new, connect to it once outside Purgatory.

With `--auth ssh-push`, git can also push new branches, and push to them again. Purgatory refuses pushes to branches that the sandbox did not make, such as `main`. It also refuses tags and deletions.

A push goes out without your review, and a new branch can start your CI. To review first, use [`purgatory accept --branch`](../review/#keep-commits) and push from your project.

For `https://` remotes on GitHub, or for `gh`, pass a token:

```sh
purgatory run --allow github --env GH_TOKEN sh -c 'gh auth setup-git && git fetch'
```

Any command in the sandbox can use this token. Make a [fine-grained token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) for one repository.

## Environment variables

A command does not see the variables of your shell. Pass the ones that it needs:

```sh
purgatory run --env CI=1 --env MY_TOKEN npm test    # MY_TOKEN keeps your value
```

For the logins of coding agents, see [Use a coding agent](../coding-agents/).
