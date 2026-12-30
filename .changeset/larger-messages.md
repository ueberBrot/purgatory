---
"purgatory": patch
---

An agent can send a message of up to 16 MiB to `purgatory mcp`. The limit was 4 MiB, which was too little for `write` with a large file.
