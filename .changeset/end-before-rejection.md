---
"purgatory": patch
---

If a `signal` stops `sandbox.run` in TypeScript, the promise now rejects only after the command has ended. You can read and accept the changes right after that. `listSandboxes` also tells whether the virtual machine of a sandbox is on.
