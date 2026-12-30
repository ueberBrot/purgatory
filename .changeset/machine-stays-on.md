---
"purgatory": patch
---

A virtual machine can now stay on: `purgatory vm start`. Then several commands can run in it at once, and servers go on in the background. What you allow at the start counts for everything in the machine. `purgatory vm stop` turns it off, and its files stay. `purgatory list` shows which machines are on.
