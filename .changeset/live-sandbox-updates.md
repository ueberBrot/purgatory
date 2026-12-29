---
"purgatory": patch
---

MCP clients can follow sandbox activity, read and subscribe to resources, and request progress and diagnostic messages. The optional TypeScript client is available from `@ueberbrot/purgatory/mcp`. Saved logs and the dashboard show MCP writes and edits.

On macOS, the TanStack AI adapter checks small workspaces for edits that the system hasn't reported when a run finishes.

**Breaking changes for MCP clients.** Call `diff` and read the current patches in the same connection before calling `accept`. A list, a truncated answer or a resource preview cannot authorize an accept. When accepting into a branch, MCP uses `--only-tip` to refuse intermediate commits and files without a patch. The command line still accepts a full series by default.

**Breaking change for exhaustive TypeScript event handlers.** If you handle every variant of `PurgatoryEvent`, add a case for `file_changed`. Its `path` is relative to the sandbox, and `edited` is true for edits and false for writes.
