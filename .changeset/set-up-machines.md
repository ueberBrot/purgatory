---
"purgatory": patch
---

On a Mac with Apple silicon, a sandbox can now be a Linux virtual machine: `purgatory run --vm npm test`. `purgatory vm setup` gets what that needs. It first shows each part with its source and size, and downloads nothing before you agree. Agents get such sandboxes with `purgatory mcp add claude --vm`, and can do the setup for you after you agree.
