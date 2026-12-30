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

### Who accepts the changes

The agent can accept changes on its own after it calls `diff`. If you want to review them first, tell the agent not to accept. Then run `purgatory diff` and `purgatory accept` yourself.

The agent can accept only what it read in a `diff` of the same connection. If a file changes after that, or if a command still runs, Purgatory refuses.

If a diff is too long for one answer, the agent can ask for a few `paths` at a time. It cannot accept a binary file, or a file with a patch over 40,000 bytes. Accept these from the command line.

With `branch`, the agent can bring in one new commit. If there are several, review each commit, and [accept them from the command line](../review/#keep-commits).

### Options

Put options after the agent name:

```sh
purgatory mcp add claude --allow npm --env CI=1
```

They apply to each command of the agent, and the agent cannot change them. If the commands need a key, store it first with `purgatory key set`, and then add `--key`. To change them, run `purgatory mcp add` again and restart the agent. To disconnect it, run `purgatory mcp remove claude`.

With `--read-only`, the agent gets only `read`, `diff`, and `logs`. For example, Codex can then review what Claude Code changed.

### Any other agent

Run `purgatory mcp config` to print the JSON for the MCP settings of your agent. If the agent does not start in your project folder, add `--project FOLDER`.

If your agent uses the command line instead of MCP, tell it to run `purgatory guide` first.

### Long commands

Purgatory stops an MCP command after 4 minutes, unless the agent asks for more time. Codex waits 5 minutes at most. To raise that, set `tool_timeout_sec` under `[mcp_servers.purgatory]` in `~/.codex/config.toml`.

### Live updates

You need this part only if you write an MCP client. In TypeScript, the [client of the package](../programs/#mcp-client) does most of it for you.

A client can ask for progress and log messages when it calls a tool. It can also subscribe to three resources of each sandbox. Their URIs start with `purgatory://sandbox/ID/`, with all 12 characters of the ID:

| Resource | What you can read |
| --- | --- |
| `state` | The sandbox ID, whether a command is running, and whether logging is on |
| `diff` | A preview of the changes. To accept changes, the client must call the tool `diff` |
| `logs` | The newest log entries as JSON, up to 40,000 bytes |

With MCP 2026-07-28, subscribe with `subscriptions/listen`. With older versions, use `resources/subscribe` for each URI. After a notification, read the resource again. When a sandbox is gone, so are its resources, but `purgatory logs` still shows its log.

A server sees the sandboxes that agents made in this project. With `--read-only`, it sees all sandboxes of the project.

With MCP 2026-07-28, the server also has the [MCP Events extension](https://github.com/modelcontextprotocol/ext-events/blob/main/specification/beta/events/events.mdx). List the events with `events/list`. Then open a stream with `events/stream`, or ask for new events with `events/poll`:

| Event | Meaning |
| --- | --- |
| `sandbox.created` | There is a new sandbox |
| `sandbox.changes_detected` | Files in the copy changed. One event can stand for several edits |
| `sandbox.policy_denied` | Purgatory refused a network or SSH request |
| `sandbox.process_exited` | A command ended with the exit code `status` |
| `sandbox.accepted` | Somebody accepted changes. `stays` tells whether the sandbox is still there |
| `sandbox.discarded` | Somebody discarded the sandbox |

Each event names its `sandbox`, and you can filter by it. Events never contain commands, output, or host names.

To get only new events, start without a cursor. To continue after a break, pass the last cursor. The server remembers the last 256 events until it ends. If you missed some, it answers with `truncated`. Then read the resources again. If you need every event, use the [logs](../logs/).

A quiet stream sends a heartbeat every 30 seconds. To end the stream, cancel the request.
