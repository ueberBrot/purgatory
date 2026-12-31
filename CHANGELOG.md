# purgatory

## 0.0.5

### Patch Changes

- [#47](https://github.com/ueberBrot/purgatory/pull/47) [`b479ff3`](https://github.com/ueberBrot/purgatory/commit/b479ff318d333f98c683d8d6345f0251d5940c81) - The install script and `purgatory upgrade` no longer say that your shell uses another Purgatory when it finds the same one through a symbolic link.

## 0.0.4

### Patch Changes

- [#30](https://github.com/ueberBrot/purgatory/pull/30) [`24f3c23`](https://github.com/ueberBrot/purgatory/commit/24f3c23bbf7664b486e38ea5701deaa0ab6df16a) - The adapters for TanStack AI and Pi Durable can use virtual machines, too: `vm: true`. The machine stays on while the agent works, so it can run several commands at once. The agent can still call the tools of your app.

- [#25](https://github.com/ueberBrot/purgatory/pull/25) [`6450d31`](https://github.com/ueberBrot/purgatory/commit/6450d3152fea3f87c20c8d14e519876b216066e0) - Claude Code, Codex, and pi can now run in a virtual machine: `purgatory run --vm --auth codex codex`. `purgatory vm setup` finds the agents that you use on your Mac and offers the same versions for Linux. Choose them with `--agents codex,pi`, or leave them out with `--agents none`.

- [#41](https://github.com/ueberBrot/purgatory/pull/41) [`7a2f0be`](https://github.com/ueberBrot/purgatory/commit/7a2f0bef37fdaf839fc29127f3239192b92a1514) - `purgatory mcp` takes batches from clients that speak MCP version 2025-03-26, as that version asks for. Each request in a batch gets its own answer as soon as it is done. The server refused every batch before, although it offered the version.

- [#12](https://github.com/ueberBrot/purgatory/pull/12) [`e3e15c1`](https://github.com/ueberBrot/purgatory/commit/e3e15c10d0ae6c46f1ba722d36c9b4e4414dfe34) - On macOS, a command now also stops when the stop signal arrives before it has started. Before, `purgatory run` and `purgatory exec` could lose such an early signal and let the command run to its end.

- [#32](https://github.com/ueberBrot/purgatory/pull/32) [`78a89b4`](https://github.com/ueberBrot/purgatory/commit/78a89b408058113f441b7b2bdee26bf8d9f28d1d) - If a `signal` stops `sandbox.run` in TypeScript, the promise now rejects only after the command has ended. You can read and accept the changes right after that. `listSandboxes` also tells whether the virtual machine of a sandbox is on.

- [#16](https://github.com/ueberBrot/purgatory/pull/16) [`4d80208`](https://github.com/ueberBrot/purgatory/commit/4d802084d4c75b8b220703e1a066db5cd465aff0) - Every error now has a code that stays the same when the text changes, such as `project_changed` or `unknown_sandbox`. Scripts and agents find it in a line of its own, and in TypeScript it is the `code` of a `PurgatoryError`.

- [#44](https://github.com/ueberBrot/purgatory/pull/44) [`b1e7b21`](https://github.com/ueberBrot/purgatory/commit/b1e7b219826c7799c7b0e0e547554309eddc327c) - `purgatory guide`, the guide for agents, is easier to follow and lists the most useful error codes. It no longer suggests the sandbox for untrusted scripts, because nobody has reviewed its security.

- [#27](https://github.com/ueberBrot/purgatory/pull/27) [`6d863a4`](https://github.com/ueberBrot/purgatory/commit/6d863a4aee0e0c262a5db5e0e7610b104f7bbc0f) - A key from `--key` goes only into the headers that services usually read a key from, such as `Authorization` and `X-Api-Key`. If your service has a header of its own, name it: `--key MY_TOKEN:X-Team-Key@api.example.com`, or `header` in TypeScript.

- [#22](https://github.com/ueberBrot/purgatory/pull/22) [`d6489bf`](https://github.com/ueberBrot/purgatory/commit/d6489bf5310deb3bf84267b89d3e859555cf2063) - A command can now use an API key or a token without seeing it. Store the key with `purgatory key set OPENAI_API_KEY`, and pass `--key OPENAI_API_KEY`. In the sandbox, the variable holds a placeholder, and only the hosts of the key get the real one. This also works for agents over MCP, and as `keys` in TypeScript. With `--auth codex`, the tokens of your ChatGPT login now stay outside of the sandbox, too.

- [#34](https://github.com/ueberBrot/purgatory/pull/34) [`b4212de`](https://github.com/ueberBrot/purgatory/commit/b4212dee2f2cb4f28a441ff33fc369afdf19cf7d) - An agent can send a message of up to 16 MiB to `purgatory mcp`. The limit was 4 MiB, which was too little for `write` with a large file.

- [#29](https://github.com/ueberBrot/purgatory/pull/29) [`3734115`](https://github.com/ueberBrot/purgatory/commit/3734115c2acbdab3a393f1e6b796b26668b98600) - A virtual machine can now stay on: `purgatory vm start`. Then several commands can run in it at once, and servers go on in the background. What you allow at the start counts for everything in the machine. `purgatory vm stop` turns it off, and its files stay. `purgatory list` shows which machines are on.

- [#29](https://github.com/ueberBrot/purgatory/pull/29) [`3734115`](https://github.com/ueberBrot/purgatory/commit/3734115c2acbdab3a393f1e6b796b26668b98600) - Agents and programs can let a virtual machine stay on, too. The MCP server has the new tools `start_vm` and `stop_vm`, and a sandbox in TypeScript has `startMachine` and `stopMachine`.

- [#26](https://github.com/ueberBrot/purgatory/pull/26) [`c01948f`](https://github.com/ueberBrot/purgatory/commit/c01948fcf9666f0789d4cc92c34f4e47f7557829) - TypeScript apps can now use virtual machines: `createSandbox({ vm: true })`. `planMachines` tells what is missing, and `setUpMachines` gets it after the user agreed, with progress and a way to stop. The MCP client takes `vm: true`, too, and then has the tool `setup_vm`.

- [#31](https://github.com/ueberBrot/purgatory/pull/31) [`132bd40`](https://github.com/ueberBrot/purgatory/commit/132bd400d1084f0f5b7813f94844f769cdf1be05) - `purgatory ui` shows which virtual machines are on. Press `m` to turn one off, so that you can accept its changes.

- [#17](https://github.com/ueberBrot/purgatory/pull/17) [`e9e963c`](https://github.com/ueberBrot/purgatory/commit/e9e963c963ec02d6c7ee760bd47c629085e243fb) - On macOS, the proxy of a command now only serves the processes of that command.

- [#32](https://github.com/ueberBrot/purgatory/pull/32) [`78a89b4`](https://github.com/ueberBrot/purgatory/commit/78a89b408058113f441b7b2bdee26bf8d9f28d1d) - Effect 4 has its own package: `@ueberbrot/purgatory-effect`. A sandbox is a service that ends with its scope, failures have typed reasons, and events and output are streams. Language models get a toolkit to run commands and to read, write and edit files in the sandbox.

- [#15](https://github.com/ueberBrot/purgatory/pull/15) [`ee484e1`](https://github.com/ueberBrot/purgatory/commit/ee484e1f2131c16f6255bb1273520a12d51f64df) - Purgatory now tells you when an allowed host can't be reached, and when a command used a plain `http://` URL. Before, only the command itself saw that. `purgatory logs` gives the reason for each host, and programs get it as a fixed word: `reason` in the `blocked` event, and the list `refused` in the `ended` event.

- [#33](https://github.com/ueberBrot/purgatory/pull/33) [`92e61ac`](https://github.com/ueberBrot/purgatory/commit/92e61ac7b188530443bf9c013b786780e24112c4) - Delete the parts for virtual machines with `purgatory vm remove`. `purgatory uninstall --purge` now shows which changes you did not accept, and asks before it deletes them. It refuses while a command or a virtual machine still runs.

- [#23](https://github.com/ueberBrot/purgatory/pull/23) [`33d1a63`](https://github.com/ueberBrot/purgatory/commit/33d1a63ee074fe3ca5f285a43e73ba12d9f5022d) - On a Mac with Apple silicon, a sandbox can now be a Linux virtual machine: `purgatory run --vm npm test`. `purgatory vm setup` gets what that needs. It first shows each part with its source and size, and downloads nothing before you agree. Agents get such sandboxes with `purgatory mcp add claude --vm`, and can do the setup for you after you agree.

## 0.0.3

### Patch Changes

- [#5](https://github.com/ueberBrot/purgatory/pull/5) [`d0d65b4`](https://github.com/ueberBrot/purgatory/commit/d0d65b45af75227989a0f843a7b30ac075c34543) - **Purgatory binary (CLI, TUI, and MCP server)**

  - **Breaking change for MCP clients.** Call `diff` and read the current patches on the same connection before calling `accept`. A file list, a truncated response or a resource preview cannot authorize acceptance. For large diffs, request a few `paths` at a time.
  - **Breaking change for MCP branch acceptance.** The MCP server always uses `--only-tip` to refuse intermediate commits and files without a patch.
  - **CLI.** Use `purgatory accept ID --branch NAME --only-tip` for the same restriction. To keep a series, review each commit and omit `--only-tip`.
  - **TUI and logs.** The `purgatory ui` dashboard and saved logs show which files an MCP client wrote or edited.
  - **MCP server.** Stream or poll sandbox events, subscribe to state, diff and log resources, and request progress and diagnostic messages. Live updates work even when saved logging is off.

  **TypeScript SDK**

  - **Breaking change for exhaustive event handlers.** If you handle every variant of `PurgatoryEvent`, add a case for `file_changed`. Its `path` is relative to the sandbox, and `edited` is true for edits and false for writes.
  - Install `@modelcontextprotocol/client@^2.6.0` and import `connectPurgatoryMcp` from `@ueberbrot/purgatory/mcp` to call typed tools, read resources and subscribe to live events.
  - On macOS, the TanStack AI adapter checks small workspaces for edits that the system hasn't reported when a run finishes.

## 0.0.2

### Patch Changes

- [`c3c42e5`](https://github.com/ueberBrot/purgatory/commit/c3c42e5ff6fdd3d1d50c301c26004755b7490c44) - On macOS, `watch` of the TanStack AI adapter no longer misses a file that changes right after it starts.

## 0.0.1

### Patch Changes

- [`6f2fa15`](https://github.com/ueberBrot/purgatory/commit/6f2fa159c18ef3395b7645dd5bea9c0d88838883) - The first release of Purgatory, for macOS on Apple silicon and for Linux on ARM and x86.

  - `purgatory run` runs a command or a coding agent in a sandbox, on a copy of your project. Your project does not change until you accept.
  - `purgatory diff` shows what changed. `purgatory accept` takes all changes or only some files, and `purgatory discard` deletes the copy.
  - The network starts closed. You allow single hosts, or a preset such as `npm`.
  - Git works in the sandbox. You can put its commits on a branch of your project, and fetch or push over SSH while your keys stay outside.
  - Claude Code, Codex, and Pi can run in a sandbox, or connect to Purgatory over MCP.
  - `purgatory ui` shows all sandboxes, their changes, and their logs in the terminal.
  - The npm package has a TypeScript interface, and adapters for TanStack AI and Pi Durable.
  - `purgatory upgrade` installs the newest release, and `purgatory uninstall` removes Purgatory.

  Do not use Purgatory in production, and do not rely on it for security isolation. Read [Limits](https://ueberbrot.github.io/purgatory/docs/limits/) first.
