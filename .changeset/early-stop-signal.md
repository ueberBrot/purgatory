---
"purgatory": patch
---

On macOS, a command now also stops when the stop signal arrives before it has started. Before, `purgatory run` and `purgatory exec` could lose such an early signal and let the command run to its end.
