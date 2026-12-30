---
title: Use a coding agent
description: Run a coding agent in a sandbox, or connect it over MCP.
---

You can use an agent in two ways. Run it in a sandbox, and all its work stays in the copy. Or run it as usual and connect it to Purgatory over [MCP](https://modelcontextprotocol.io), the standard way for agents to call tools.

## Run an agent in the sandbox

The agent never sees your key or token. It gets a placeholder, and Purgatory puts the real one into its requests. See [Keys and tokens](../network/#keys-and-tokens).

On a Mac with Apple silicon, Claude Code, Codex, and Pi can also run in a [Linux virtual machine](../virtual-machines/#coding-agents).

### Claude Code

1. Create a token with `claude setup-token`.
2. Store the token. Purgatory asks for it:

   ```sh
   purgatory key set CLAUDE_CODE_OAUTH_TOKEN
   ```

3. Run:

   ```sh
   purgatory run --allow claude --key CLAUDE_CODE_OAUTH_TOKEN claude
   ```

If you have an API key, use the name `ANTHROPIC_API_KEY` in both commands instead. Purgatory does not use your Claude login, because [Anthropic does not allow it](https://code.claude.com/docs/en/legal-and-compliance) for other tools.

Your own Claude Code settings stay outside. In each new sandbox, Claude Code asks if you trust the folder. With `--allow claude`, Purgatory also turns off its updates, usage reports, and plugin downloads. Features that need these, such as Remote Control, do not work there.

### Codex

```sh
purgatory run --auth codex codex
```

`--auth codex` lends Codex your ChatGPT login from `~/.codex/auth.json` and allows its hosts. The tokens of the login stay outside the sandbox. If the login expired, run `codex` once outside Purgatory to renew it.

For `codex exec`, you can use an API key instead. Store it with `purgatory key set CODEX_API_KEY` and pass `--key CODEX_API_KEY`.

Your own Codex settings stay outside. In the sandbox, Codex gets settings that work there, without plugins and update checks. It asks once if you trust the folder. At the start, Codex also looks for news on `raw.githubusercontent.com`. Purgatory blocks this, and Codex works without it.

### Other agents

Store the API key of the agent, and name the hosts that it is for:

```sh
purgatory key set EXAMPLE_API_KEY
purgatory run --key EXAMPLE_API_KEY@api.example.com my-agent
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
| `accept` | Copies changes into your project, or brings one new commit into a branch |
| `create`, `discard` | Make one more sandbox, or delete one |

The agent can accept changes on its own after calling `diff` in the same connection. If you want to review them first, tell the agent not to accept. Then run `purgatory diff` and `purgatory accept` yourself. Purgatory checks that the changes still match when it copies them. The agent must wait for commands to finish and read the patches. A list, a resource preview, a truncated answer, or a diff from another connection cannot authorize an accept. For a long diff, the agent can ask for a few `paths` at a time. For a binary file or a single patch over 40,000 bytes, inspect the file in the copy and use the command line to accept it.

With `branch`, the agent can bring in one new commit. Each changed file needs a patch in the diff. The final diff can't show everything in earlier commits, such as a file added and then deleted. For a series, review each commit in the sandbox and [accept into a branch from the command line](../review/#keep-commits).

### Options

Put options after the agent name:

```sh
purgatory mcp add claude --allow npm --env CI=1
```

They apply to each command of the agent, and the agent cannot change them. If the commands need a key, store it first with `purgatory key set`, and then add `--key`. To change them, run `purgatory mcp add` again and restart the agent. To disconnect it, run `purgatory mcp remove claude`.

With `--read-only`, the agent gets only `read`, `diff`, and `logs`. For example, Codex can then review what Claude Code changed.

### Live updates

Clients can request progress on tool calls and subscribe to sandbox resources. They can also request diagnostic messages for tool calls with a log level. Each active sandbox has three URIs under `purgatory://sandbox/ID/`. Use the full 12-character ID.

| Resource | What you can read |
| --- | --- |
| `state` | The sandbox ID, whether a command is running, and whether logging is on |
| `diff` | A preview of the changes |
| `logs` | The latest complete JSON log entries that fit in the last 40,000 bytes |

A writable server sees copies made by agents in this project. A read-only server sees every copy of this project. When a sandbox is gone, its resources disappear. You can still use [the command line](../logs/) to read a saved log.

Clients using MCP 2026-07-28 can use `subscriptions/listen`. Older clients can subscribe to an individual URI with `resources/subscribe`. A notification means the client should read the resource again. A client decides which notifications reach its model or appear on screen.

Purgatory also advertises the optional [MCP Events extension](https://github.com/modelcontextprotocol/ext-events/blob/main/specification/beta/events/events.mdx) on modern connections. A client can list the events with `events/list`, open a stream with `events/stream`, or use `events/poll`. Both delivery methods work over stdio with logging off. See the [TypeScript example](../programs/#mcp-client).

| Event | Meaning |
| --- | --- |
| `sandbox.created` | A sandbox became visible |
| `sandbox.changes_detected` | The copy changed. Read the diff to see what changed |
| `sandbox.policy_denied` | Purgatory refused a network or SSH request |
| `sandbox.process_exited` | A command ended with exit code `status` |
| `sandbox.accepted` | Changes were accepted. `stays` says whether the sandbox remains |
| `sandbox.discarded` | A sandbox was discarded |

Each event identifies the `sandbox`. You can filter by that field. Commands, output and host names stay out of event payloads. File checks run on demand and can group several edits into one update. The stream sends a heartbeat after 30 seconds of silence by default. Cancel the request to stop it.

Start without a cursor to follow new activity. Within one server process, a cursor can replay up to 256 recent events. Push and poll share event IDs. Refresh the inventory and read the resources again if the server reports `truncated`, or after reconnecting. Live updates are best effort. Use [saved logs](../logs/) for history.

### Any other agent

Run `purgatory mcp config` to print the JSON for the MCP settings of your agent. If the agent does not start in your project folder, add `--project FOLDER`.

If your agent uses the command line instead of MCP, tell it to run `purgatory guide` first.

### Long commands

Purgatory stops an MCP command after 4 minutes, unless the agent asks for more time. Codex waits 5 minutes at most. To raise that, set `tool_timeout_sec` under `[mcp_servers.purgatory]` in `~/.codex/config.toml`.
