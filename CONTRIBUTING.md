# Contribute to Purgatory

## Layout

- `apps/cli/`: Purgatory and its unit tests
- `packages/`: Blood packages that Purgatory consists of, the TypeScript package, and per-platform binary packages
- `scripts/`: packaging and version scripts
- `e2e/`: end-to-end tests with real agents and [aimock](https://github.com/CopilotKit/aimock)
- `bench/`: Docker comparison benchmark
- `apps/site/`: Astro and Starlight website and docs
- `.github/`: CI and release workflows

## Build and test

Install [Blood](https://github.com/anomalyco/blood) 0.0.26, [Vite+](https://viteplus.dev), and [Bun](https://bun.sh). On Linux, also install `bubblewrap`, `clang`, `lld`, and `netcat-openbsd`.

The tasks are in `vite.config.ts`. Run them in the root of the repository:

```sh
vp install           # once
vp run setup         # once, after vp install
vp run build         # builds ./purgatory
vp run check         # checks Blood, TypeScript, Semguard, Spock, and the website
vp run semguard      # checks dependency boundaries, rules and specs
vp run spock         # checks the models in spec/ and their deliberate counterexamples
vp run test          # runs both kinds of tests
vp run test:blood    # only the tests of Purgatory itself
vp run test:e2e      # only the end-to-end tests
```

On a pull request, CI tests only Linux. Machines with macOS are rare, so they run for a release, or when a maintainer starts CI by hand. If you use a Mac, run `vp run check` and `vp run test` before you open a pull request.

`vp run` alone shows all tasks. What you write after the name of a task goes to its command, such as in `vp run test:e2e e2e/mcp`.

On Linux, build Purgatory first and pass it to the tests:

```sh
blood build purgatory.main -o ./purgatory
PURGATORY_TESTED_PROGRAM=$PWD/purgatory vp run test:blood
```

End-to-end tests skip agents that are not installed. `vp run bench` needs `hyperfine` 2, Node.js 24, and Docker.

The MCP tests cover three layers in `e2e/mcp/` and `apps/cli/src/mcp/`.

- aimock plays the model for the installed Claude Code, Codex and Pi programs. Each agent writes a file, checks its log, tries to accept too early, reads the diff and retries.
- The TypeScript SDK and stdio tests check progress, subscriptions, replay and cancellation. They exercise the wire protocol even when an agent doesn't forward notifications to its model.
- Blood tests use `provide` with `Stdio.BrokenPipe`, `Stdio.Full`, `Stdio.Capture` and `Clock.Test` to simulate write failures and control the heartbeat clock.

Keep the cursor and review models in `spec/` in sync with the server. The counterexamples must still fail their named invariant, or Spock will fail the suite.

### Agent checks

After `vp install`, reopen the trusted checkout in Codex or Claude Code and approve project hooks and the Semguard MCP server if prompted. Both clients start the project server with `vp exec semguard mcp`. The project settings live in `.codex/config.toml` and `.mcp.json`. They apply to contributors working on Purgatory. Installing the Purgatory CLI does not install them in other projects.

`.codex/hooks.json` and `.claude/settings.json` run Semguard on prompt submission and at the end of a turn. Claude also runs it when a subagent starts or stops. The stop hook checks changed Spock models once per turn. The hooks skip checks when dependencies are missing. CI runs both checks independently of the hooks.

Semguard checks the package boundaries, including transitive imports from the standalone TypeScript API into optional SDKs. The website has its own workspace and check.

If you update Blood, pin the same tag in `skills-lock.json` and refresh `.agents/skills/blood`.
Use the versioned `SKILL.md` bundled with the compiler if the tag still names an older release.
Also update `.github/blood-checksums.txt` and copy `LICENSE`, `THIRD-PARTY-NOTICES.md`, and `UNICODE-LICENSE.txt` into `licenses/blood`.

## Website

```sh
vp run site:dev        # shows it on http://localhost:4321, and updates it when you change a file
vp run site:check
vp run site:build
vp run site:preview    # shows what the build made
```

Docs live in `apps/site/src/content/docs`, and screenshots in `apps/site/src/assets/screenshots`.

## Packages and changesets

`vp run pack ARCHIVES TO` builds the npm packages from release archives. The npm packages in `packages/` are private, because only packed packages contain the program.

For user-facing changes, run `vp exec changeset`, and commit the file that it writes. Do not change a version or `CHANGELOG.md` by hand.
