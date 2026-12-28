# Contribute to Purgatory

## Layout

- `src/`: Purgatory and its unit tests
- `packages/`: the TypeScript package and per-platform binary packages
- `scripts/`: packaging and version scripts
- `e2e/`: end-to-end tests with real agents and [aimock](https://github.com/CopilotKit/aimock)
- `bench/`: Docker comparison benchmark
- `apps/site/`: Astro and Starlight website and docs
- `.github/`: CI and release workflows

## Build and test

Install [Blood](https://github.com/anomalyco/blood) 0.0.25, [Vite+](https://viteplus.dev), and [Bun](https://bun.sh). On Linux, also install `bubblewrap`, `clang`, `lld`, and `netcat-openbsd`.

The tasks are in `vite.config.ts`. Run them in the root of the repository:

```sh
vp install           # once
vp run setup         # once, after vp install
vp run build         # builds ./purgatory
vp run check         # checks Purgatory, the TypeScript code, and the website
vp run test          # runs both kinds of tests
vp run test:blood    # only the tests of Purgatory itself
vp run test:e2e      # only the end-to-end tests
```

`vp run` alone shows all tasks. What you write after the name of a task goes to its command, such as in `vp run test:e2e e2e/mcp.test.ts`.

On Linux, build Purgatory first and pass it to the tests:

```sh
blood build purgatory.main -o ./purgatory
PURGATORY_TESTED_PROGRAM=$PWD/purgatory vp run test:blood
```

End-to-end tests skip agents that are not installed. `vp run bench` needs `hyperfine` 2, Node.js 24, and Docker.

If you update Blood, update `.github/blood-checksums.txt` and copy `LICENSE`, `THIRD-PARTY-NOTICES.md`, and `UNICODE-LICENSE.txt` into `licenses/blood`.

## Website

```sh
vp run site:dev        # shows it on http://localhost:4321, and updates it when you change a file
vp run site:check
vp run site:build
vp run site:preview    # shows what the build made
```

Docs live in `apps/site/src/content/docs`, and screenshots in `apps/site/src/assets/screenshots`.

## Packages and releases

`vp run pack ARCHIVES TO` builds the npm packages from release archives. The folders in `packages/` are private, because only packed packages contain the program.

For user-facing changes, run `vp exec changeset`, and commit the file that it writes. Do not change a version or `CHANGELOG.md` by hand.

When changesets are on `main`, CI opens the pull request "Release the next version", and updates it with each new changeset. It has the new version and the changelog. Merge it to start the release. Each step needs the one before it:

1. CI builds and tests Purgatory for all systems.
2. CI publishes the packages to npm: first the programs, and the main package when npm shows all of them. This can take some minutes.
3. The release on GitHub appears with the text from `CHANGELOG.md`, and with `purgatory-macos-arm64.tar.gz` (macOS 15), `purgatory-linux-arm64.tar.gz` (glibc 2.34), and `purgatory-linux-x86_64.tar.gz` (glibc 2.34 with AVX2). From now on, `install.sh` installs this version.
4. The website goes online.

If a step fails, run the failed jobs again. CI skips packages that are already on npm.

There is no npm token, because npm trusts the workflow. npm needs this once for each package, and only for packages that exist. For a new package, run `npm stage publish --access public` in a folder with a placeholder first. Then run:

```sh
npm trust github @ueberbrot/NAME --repo ueberBrot/purgatory --file ci.yml --env npm --allow-publish
```
