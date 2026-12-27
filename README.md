# Purgatory

Purgatory runs commands and coding agents in a sandbox, on a copy of your project. Your project does not change until you accept. Purgatory runs on macOS and Linux.

> [!WARNING]
> **Do not use Purgatory in production, and do not rely on it for security isolation**, for example to contain hostile code.
>
> - Purgatory is written in [Blood](https://github.com/anomalyco/blood), a new language that is not stable yet. A new version of Blood can break Purgatory.
> - Purgatory itself is not stable either. Commands, settings, and file formats can change without notice, and an update can break your scripts.
> - Nobody has reviewed the security of Blood or Purgatory.
>
> Read [Limits](https://ueberbrot.github.io/purgatory/docs/limits/) before you use it.

- `purgatory diff` shows every change. You accept all of them, only some files, or none.
- The network starts closed. Purgatory names each host that it blocked, and you allow what the command needs.
- Git works in the sandbox. You can put its commits on a branch of your project, and fetch or push over SSH while your keys stay outside.
- Claude Code, Codex, and Pi can run in a sandbox, or connect to Purgatory over MCP.
- Your app can use sandboxes through a [typed TypeScript interface](https://ueberbrot.github.io/purgatory/docs/programs/#typescript), or with TanStack AI and Pi Durable.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/site/src/assets/screenshots/dashboard-dark.png">
  <img alt="The dashboard with sandboxes, changed files, and a file diff" src="apps/site/src/assets/screenshots/dashboard-light.png">
</picture>

## Install

Purgatory needs macOS 15 or later on Apple silicon, or Linux with [bubblewrap](https://github.com/containers/bubblewrap).

```sh
curl -fsSL https://ueberbrot.github.io/purgatory/install.sh | sh
```

To update Purgatory, run `purgatory upgrade`. To remove it, run `purgatory uninstall`. You can also [install it with npm or build it from source](https://ueberbrot.github.io/purgatory/docs/install/).

## Use

```sh
cd ~/code/my-project
purgatory run npm test    # copy the project, and run the command in the copy
purgatory diff            # show what the command changed
purgatory accept          # copy the changes into the project
```

To delete the copy instead, run `purgatory discard`. To see all sandboxes, run `purgatory ui`.

## Docs

- [Get started](https://ueberbrot.github.io/purgatory/docs/install/)
- [Review and accept changes](https://ueberbrot.github.io/purgatory/docs/review/)
- [Use a coding agent](https://ueberbrot.github.io/purgatory/docs/coding-agents/)
- [Allow hosts, ports, and logins](https://ueberbrot.github.io/purgatory/docs/network/)
- [Logs and settings](https://ueberbrot.github.io/purgatory/docs/logs/)
- [Scripts and TypeScript](https://ueberbrot.github.io/purgatory/docs/programs/)
- [Limits](https://ueberbrot.github.io/purgatory/docs/limits/)

Run `purgatory help` for all commands.

## Performance

Median times on an M1 Max with macOS 26.6 and Docker Desktop 29:

| | No sandbox | Purgatory | Docker |
| --- | --- | --- | --- |
| Start a command | 1 ms | 16 ms | 39 ms in a running container, 141 ms in a new one |
| Write, read, and delete 5,000 small files | 0.90 s | 0.86 s | 1.5 s in a shared folder, 0.19 s on the container disk |
| Copy a project of 50,000 files | | 1.5 s | |

## Contribute

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to build and test Purgatory.

## License

[ISC License](LICENSE), without warranty. The rules of the macOS sandbox follow [`@anthropic-ai/sandbox-runtime`](https://github.com/anthropics/sandbox-runtime) (Apache-2.0). [NOTICE](NOTICE) lists third-party code.
