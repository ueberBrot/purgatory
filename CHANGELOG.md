# purgatory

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
