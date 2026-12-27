---
title: Use a coding agent
description: Run a coding agent in a sandbox, or connect it over MCP.
---

You can use an agent in two ways. Run it in a sandbox, and all its work stays in the copy. Or run it as usual and connect it to Purgatory over [MCP](https://modelcontextprotocol.io), the standard way for agents to call tools.

## Run an agent in the sandbox

A command in the sandbox can read each token that you pass, and send it to any host that you allow.

### Claude Code

1. Create a token with `claude setup-token`.
2. Put the token in the variable `CLAUDE_CODE_OAUTH_TOKEN` in your shell.
3. Run:

   ```sh
   purgatory run --allow claude --env CLAUDE_CODE_OAUTH_TOKEN claude
   ```

If you have an API key, pass it with `--env ANTHROPIC_API_KEY` instead. Purgatory does not use your Claude login, because [Anthropic does not allow it](https://code.claude.com/docs/en/legal-and-compliance) for other tools.

Your own Claude Code settings stay outside. In each new sandbox, Claude Code asks if you trust the folder. With `--allow claude`, Purgatory also turns off its updates, usage reports, and plugin downloads. Features that need these, such as Remote Control, do not work there.

### Codex

```sh
purgatory run --auth codex codex
```

`--auth codex` lends Codex your ChatGPT login from `~/.codex/auth.json` and allows its hosts. If the login expired, run `codex` once outside Purgatory to renew it.

Your own Codex settings stay outside. In the sandbox, Codex gets settings that work there, without plugins and update checks. It asks once if you trust the folder. At the start, Codex also looks for news on `raw.githubusercontent.com`. Purgatory blocks this, and Codex works without it.

### Other agents

Allow the hosts of the agent and pass its API key by name:

```sh
purgatory run --allow api.example.com --env EXAMPLE_API_KEY my-agent
```

If the agent installs packages, also allow the [group](../network/#hosts) of its package manager, such as `--allow npm`.

## Connect an agent over MCP

Connect the agent once, then restart it:

```sh
purgatory mcp add claude    # or codex, or pi
```

Ask the agent to work in a Purgatory sandbox. It gets these tools:

| Tool | What it does |
| --- | --- |
| `run` | Runs a command. The first call makes a sandbox |
| `read`, `write`, `edit` | Work with files in the sandbox |
| `diff` | Shows what changed |
| `logs` | Shows what ran and what Purgatory blocked |
| `accept` | Copies changes into your project, or commits into a branch |
| `create`, `discard` | Make one more sandbox, or delete one |

The agent can accept changes on its own. If you want to review them first, tell the agent not to accept. Then run `purgatory diff` and `purgatory accept` yourself.

### Options

Put options after the agent name:

```sh
purgatory mcp add claude --allow npm --env CI=1
```

They apply to each command of the agent, and the agent cannot change them. To change them, run `purgatory mcp add` again and restart the agent. To disconnect it, run `purgatory mcp remove claude`.

With `--read-only`, the agent gets only `read`, `diff`, and `logs`. For example, Codex can then review what Claude Code changed.

### Any other agent

Run `purgatory mcp config` to print the JSON for the MCP settings of your agent. If the agent does not start in your project folder, add `--project FOLDER`.

If your agent uses the command line instead of MCP, tell it to run `purgatory guide` first.

### Long commands

Purgatory stops an MCP command after 4 minutes, unless the agent asks for more time. Codex waits 5 minutes at most. To raise that, set `tool_timeout_sec` under `[mcp_servers.purgatory]` in `~/.codex/config.toml`.
