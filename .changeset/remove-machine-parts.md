---
"purgatory": patch
---

Delete the parts for virtual machines with `purgatory vm remove`. `purgatory uninstall --purge` now shows which changes you did not accept, and asks before it deletes them. It refuses while a command or a virtual machine still runs.
