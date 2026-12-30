# Purgatory for Effect

[Purgatory](https://www.npmjs.com/package/@ueberbrot/purgatory) runs commands and coding agents in a sandbox, on a copy of your project. Nothing changes until you accept. This package makes the sandbox a service for [Effect](https://effect.website) 4.2 or later.

> **Do not use Purgatory to contain hostile code.** It protects your project from an agent's mistakes, but a command in the sandbox can still read many of your other files. Nobody has reviewed the security of Purgatory or of [Blood](https://github.com/anomalyco/blood), the new language it is written in. Read [Limits](https://ueberbrot.github.io/purgatory/docs/limits/) first.
>
> Commands, settings, and file formats can still change between versions.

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
    const read = yield* sandbox.changes;

    yield* sandbox.accept(read).pipe(
      Effect.catchReason("PurgatoryError", "project_changed", () =>
        sandbox.accept(read, { merge: true }),
      ),
    );
  }
});

await update.pipe(Effect.provide(Sandbox.layer({ allow: ["npm"] })), Effect.runPromise);
```

At the end of its scope, the sandbox stops what still runs and is deleted, unless you set `keep: true`.

`@ueberbrot/purgatory-effect/ai` has a toolkit for the language models of `effect/ai`. With it, a model runs commands and reads, writes, and edits files in the sandbox. `effect/ai` is not stable yet, so a new version of Effect can break this part.

Read [the docs](https://ueberbrot.github.io/purgatory/docs/programs/#effect) for more.

Purgatory is licensed under the ISC License, without warranty. The file `NOTICE` lists third-party code.
