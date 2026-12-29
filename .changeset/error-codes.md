---
"purgatory": patch
---

Every error now has a code that stays the same when the text changes, such as `project_changed` or `unknown_sandbox`. Scripts and agents find it in a line of its own, and in TypeScript it is the `code` of a `PurgatoryError`.
