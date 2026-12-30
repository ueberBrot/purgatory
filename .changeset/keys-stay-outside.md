---
"purgatory": patch
---

A command can now use an API key or a token without seeing it. Store the key with `purgatory key set OPENAI_API_KEY`, and pass `--key OPENAI_API_KEY`. In the sandbox, the variable holds a placeholder, and only the hosts of the key get the real one. This also works for agents over MCP, and as `keys` in TypeScript. With `--auth codex`, the tokens of your ChatGPT login now stay outside of the sandbox, too.
