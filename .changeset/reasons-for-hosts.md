---
"purgatory": patch
---

Purgatory now tells you when an allowed host can't be reached, and when a command used a plain `http://` URL. Before, only the command itself saw that. `purgatory logs` gives the reason for each host, and programs get it as a fixed word: `reason` in the `blocked` event, and the list `refused` in the `ended` event.
