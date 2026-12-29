# Purgatory

Purgatory runs coding agents and other commands in a sandbox, on a copy of your project. Your project does not change until you accept. Purgatory runs on macOS and Linux.

> [!WARNING]
> **Do not use Purgatory in production, and do not rely on it for security isolation**, for example to contain hostile code.
>
> Purgatory is written in [Blood](https://github.com/anomalyco/blood), a new language that is not stable yet. Commands, settings, and file formats can change without notice. Nobody has reviewed the security of Blood or Purgatory.
>
> Read [Limits](https://ueberbrot.github.io/purgatory/docs/limits/) before you use it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/site/src/assets/screenshots/dashboard-dark.png">
  <img alt="The dashboard with sandboxes, changed files, and a file diff" src="apps/site/src/assets/screenshots/dashboard-light.png">
</picture>

## Set it up with your agent

Copy this prompt into Claude Code, Codex, Pi, or another coding agent:

```text
Set up Purgatory for me. Purgatory runs commands in a sandbox, on a copy of my project.

1. Run `purgatory --version`. If the command does not exist, install Purgatory:
   curl -fsSL https://ueberbrot.github.io/purgatory/install.sh | sh
   If your shell still does not find it, use ~/.local/bin/purgatory.
2. On Linux, make sure that /usr/bin/bwrap exists. If it does not, tell me how to install bubblewrap.
3. Connect yourself with `purgatory mcp add claude`. If you are Codex or Pi, write `codex` or `pi`
   instead of `claude`. If you are another agent, run `purgatory mcp config`, and add the JSON that
   it prints to your MCP settings.
4. Tell me to restart you, because you get the new tools only after a restart.
```

After the restart, try it in a project:

```text
Run the tests in a Purgatory sandbox, and fix what fails there. Show me the diff.
Do not accept the changes. I want to review them first.
```

## Connect it yourself

Install Purgatory on macOS 15 or later with Apple silicon, or on Linux with [bubblewrap](https://github.com/containers/bubblewrap):

```sh
curl -fsSL https://ueberbrot.github.io/purgatory/install.sh | sh
```

Then connect your agent over [MCP](https://modelcontextprotocol.io), the standard way for agents to call tools:

<details>
<summary>Claude Code</summary>

Run this command, and restart Claude Code:

```sh
purgatory mcp add claude
```

</details>

<details>
<summary>Codex</summary>

Run this command, and restart Codex:

```sh
purgatory mcp add codex
```

</details>

<details>
<summary>Pi</summary>

Run this command, and restart Pi:

```sh
purgatory mcp add pi
```

</details>

<details>
<summary>Another agent</summary>

Print the JSON for the MCP settings of your agent, and paste it there:

```sh
purgatory mcp config
```

If the agent does not start in your project folder, add `--project FOLDER`.

</details>

<details>
<summary>Allow hosts, or let the agent only read</summary>

The sandbox has no network until you allow a host. Put options after the name of the agent:

```sh
purgatory mcp add claude --allow npm      # commands can reach the npm registry
purgatory mcp add claude --read-only      # the agent can see files, changes, and logs, but not change them
```

To change the options, run `purgatory mcp add` again, and restart the agent.

</details>

The agent can accept changes on its own after calling `diff` in the same MCP connection. If you want to review them first, tell it not to accept. Then run `purgatory diff` and `purgatory accept` yourself.

## Docs

The [documentation](https://ueberbrot.github.io/purgatory/docs/install/) explains everything else:

- [Install with npm, or build from source](https://ueberbrot.github.io/purgatory/docs/install/)
- [Review and accept changes](https://ueberbrot.github.io/purgatory/docs/review/)
- [Run an agent inside the sandbox](https://ueberbrot.github.io/purgatory/docs/coding-agents/)
- [Allow hosts, ports, and logins](https://ueberbrot.github.io/purgatory/docs/network/)
- [Logs and settings](https://ueberbrot.github.io/purgatory/docs/logs/)
- [Scripts and TypeScript](https://ueberbrot.github.io/purgatory/docs/programs/)
- [Limits](https://ueberbrot.github.io/purgatory/docs/limits/)

To build and test Purgatory, read [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[ISC License](LICENSE), without warranty. The rules of the macOS sandbox follow [`@anthropic-ai/sandbox-runtime`](https://github.com/anthropics/sandbox-runtime) (Apache-2.0). [NOTICE](NOTICE) lists third-party code.
