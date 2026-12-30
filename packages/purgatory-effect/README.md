# Purgatory for Effect

[Purgatory](https://www.npmjs.com/package/@ueberbrot/purgatory) runs commands and coding agents in a sandbox, on a copy of your project. Nothing changes until you accept. This package makes the sandbox a service for [Effect](https://effect.website) 4.2 or later.

> **Do not use Purgatory in production, and do not rely on it for security isolation**, for example to contain hostile code. Purgatory is written in [Blood](https://github.com/anomalyco/blood), a new language that is not stable yet. Commands, settings, and file formats of Purgatory can change without notice too. Nobody has reviewed the security of Blood or Purgatory.

```sh
npm install @ueberbrot/purgatory-effect effect
```

```ts
import { Sandbox } from "@ueberbrot/purgatory-effect";
import { Effect } from "effect";

const update = Effect.gen(function* () {
  const sandbox = yield* Sandbox;
  const { exitCode } = yield* sandbox.run("npm update && npm test");

  if (exitCode === 0) {
    yield* sandbox.accept(yield* sandbox.changes);
  }
});

await update.pipe(
  Effect.provide(Sandbox.layer({ allow: ["npm"] })),
  Effect.catchReason("PurgatoryError", "project_changed", ({ fix }) => Effect.logWarning(fix)),
  Effect.runPromise,
);
```

At the end of its scope, the sandbox stops what still runs and is deleted, unless you set `keep: true`.

`@ueberbrot/purgatory-effect/ai` has a toolkit for the language models of `effect/ai`. With it, a model runs commands and reads, writes, and edits files in the sandbox.

Read [the docs](https://ueberbrot.github.io/purgatory/docs/programs/#effect) for more.

Purgatory is licensed under the ISC License, without warranty. The file `NOTICE` lists third-party code.
