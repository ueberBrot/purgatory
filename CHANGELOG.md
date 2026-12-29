# purgatory

## 0.0.3

### Patch Changes

- [#5](https://github.com/ueberBrot/purgatory/pull/5) [`d0d65b4`](https://github.com/ueberBrot/purgatory/commit/d0d65b45af75227989a0f843a7b30ac075c34543) - **Purgatory binary (CLI, TUI, and MCP server)**

  - **Breaking change for MCP clients.** Call `diff` and read the current patches on the same connection before calling `accept`. A file list, a truncated response or a resource preview cannot authorize acceptance. For large diffs, request a few `paths` at a time.
  - **Breaking change for MCP branch acceptance.** The MCP server always uses `--only-tip` to refuse intermediate commits and files without a patch.
  - **CLI.** Use `purgatory accept ID --branch NAME --only-tip` for the same restriction. To keep a series, review each commit and omit `--only-tip`.
  - **TUI and logs.** The `purgatory ui` dashboard and saved logs show which files an MCP client wrote or edited.
  - **MCP server.** Stream or poll sandbox events, subscribe to state, diff and log resources, and request progress and diagnostic messages. Live updates work even when saved logging is off.

  **TypeScript SDK**

  - **Breaking change for exhaustive event handlers.** If you handle every variant of `PurgatoryEvent`, add a case for `file_changed`. Its `path` is relative to the sandbox, and `edited` is true for edits and false for writes.
  - Install `@modelcontextprotocol/client@^2.6.0` and import `connectPurgatoryMcp` from `@ueberbrot/purgatory/mcp` to call typed tools, read resources and subscribe to live events.
  - On macOS, the TanStack AI adapter checks small workspaces for edits that the system hasn't reported when a run finishes.

## 0.0.2

### Patch Changes

- [`c3c42e5`](https://github.com/ueberBrot/purgatory/commit/c3c42e5ff6fdd3d1d50c301c26004755b7490c44) - On macOS, `watch` of the TanStack AI adapter no longer misses a file that changes right after it starts.

## 0.0.1

### Patch Changes

- [`6f2fa15`](https://github.com/ueberBrot/purgatory/commit/6f2fa159c18ef3395b7645dd5bea9c0d88838883) - The first release of Purgatory, for macOS on Apple silicon and for Linux on ARM and x86.

  - `purgatory run` runs a command or a coding agent in a sandbox, on a copy of your project. Your project does not change until you accept.
  - `purgatory diff` shows what changed. `purgatory accept` takes all changes or only some files, and `purgatory discard` deletes the copy.
  - The network starts closed. You allow single hosts, or a preset such as `npm`.
  - Git works in the sandbox. You can put its commits on a branch of your project, and fetch or push over SSH while your keys stay outside.
  - Claude Code, Codex, and Pi can run in a sandbox, or connect to Purgatory over MCP.
  - `purgatory ui` shows all sandboxes, their changes, and their logs in the terminal.
  - The npm package has a TypeScript interface, and adapters for TanStack AI and Pi Durable.
  - `purgatory upgrade` installs the newest release, and `purgatory uninstall` removes Purgatory.

  Do not use Purgatory in production, and do not rely on it for security isolation. Read [Limits](https://ueberbrot.github.io/purgatory/docs/limits/) first.
