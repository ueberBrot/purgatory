---
title: Logs and settings
description: Read what ran in a sandbox, and set what Purgatory logs.
---

## Read a log

Each sandbox has a log. It shows the commands, how they ended, the blocked hosts, and what you accepted.

```sh
purgatory logs                # all logs, the newest first
purgatory logs ID             # the log of one sandbox
purgatory logs ID --follow    # the same, live
purgatory logs --follow       # everything that happens next, in any sandbox
```

```text
09:41:52  $ node scripts/upload.js
          ✗ Failed with exit status 1 after 312 ms
          ▲ Blocked example.com. To allow it: --allow example.com
```

If an agent writes or edits a file over [MCP](../coding-agents/#connect-an-agent-over-mcp), the log names the file, but not its contents. If a command changes files, the log shows only the command. To see the changes, run `purgatory diff`.

A log holds the full command line, but only the names of `--env` variables. By default, it leaves out command output, because output can hold secrets.

Logs are files in `~/.purgatory/logs`. Purgatory never sends them anywhere. A log stays after you accept or discard its sandbox.

## Use logs in other programs

`--json` prints one JSON event per line. `--otel` prints OpenTelemetry logs as OTLP JSON. Both work with `--follow`:

```sh
purgatory logs --follow --json
```

## Settings

Run `purgatory config` to see your settings. Run `purgatory config init` to make the settings file `~/.purgatory/purgatory.blood`. If you prefer JSON, add `--json`.

| Setting | Default | Option | What it means |
| --- | --- | --- | --- |
| `log` | `true` | `--log`, `--no-log` | Keep a log |
| `log_output` | `false` | `--log-output`, `--no-log-output` | Log command output too |
| `log_days` | `30` | | Days until Purgatory deletes a log. `0` keeps it forever |

The options work with `run`, `create`, and `mcp`, and they override the file.
