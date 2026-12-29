---
"purgatory": patch
---

**CLI and MCP server**

- **Breaking change for MCP clients.** Call `diff` and read the current patches on the same connection before calling `accept`. A file list, a truncated response or a resource preview cannot authorize acceptance. For large diffs, request a few `paths` at a time.
- **Breaking change for MCP branch acceptance.** MCP uses `--only-tip` to refuse intermediate commits and files without a patch. To keep a series, review each commit and use `purgatory accept ID --branch NAME` from the command line.
- Follow sandbox activity by streaming or polling events, subscribe to state, diff and log resources, and request progress and diagnostic messages. Live updates work even when saved logging is off.
- Saved logs and `purgatory ui` show which files an MCP client wrote or edited.

**TypeScript SDK**

- **Breaking change for exhaustive event handlers.** If you handle every variant of `PurgatoryEvent`, add a case for `file_changed`. Its `path` is relative to the sandbox, and `edited` is true for edits and false for writes.
- Install `@modelcontextprotocol/client@^2.6.0` and import `connectPurgatoryMcp` from `@ueberbrot/purgatory/mcp` to call typed tools, read resources and subscribe to live events.
- On macOS, the TanStack AI adapter checks small workspaces for edits that the system hasn't reported when a run finishes.
