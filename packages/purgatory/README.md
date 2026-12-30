# Purgatory

Purgatory runs commands and coding agents in a sandbox, on a copy of your project. Nothing changes until you accept.

> **Do not use Purgatory in production, and do not rely on it for security isolation**, for example to contain hostile code. Purgatory is written in [Blood](https://github.com/anomalyco/blood), a new language that is not stable yet. Commands, settings, and file formats of Purgatory can change without notice too. Nobody has reviewed the security of Blood or Purgatory.

```sh
npm install --global @ueberbrot/purgatory    # or: bun add --global @ueberbrot/purgatory
cd ~/code/my-project
purgatory run npm test    # copy the project, and run the command in the copy
purgatory diff            # show what the command changed
purgatory accept          # copy the changes into the project
```

The package works on macOS 15 or later with Apple silicon, and on Linux (ARM or x86) with glibc 2.34 or later and [bubblewrap](https://github.com/containers/bubblewrap).

## TypeScript

Your app can use sandboxes too:

```ts
import { createSandbox } from "@ueberbrot/purgatory";

await using sandbox = await createSandbox({ allow: ["npm"] });
const { exitCode } = await sandbox.run("npm update && npm test");

if (exitCode === 0) {
  await sandbox.accept(await sandbox.changes());
}
```

### MCP

Install `@modelcontextprotocol/client@^2.6.0` to use the optional MCP client. It supports typed tools, resources and [live events](https://ueberbrot.github.io/purgatory/docs/coding-agents/#live-updates).

```ts
import { connectPurgatoryMcp } from "@ueberbrot/purgatory/mcp";

await using reader = await connectPurgatoryMcp({ readOnly: true });
const exits = await reader.subscribe("sandbox.process_exited");
for await (const { data } of exits) {
  console.log(data.sandbox, data.status);
}
```

A writable connection can run commands and change files. Before `call("accept", { sandbox })`, use `call("diff", { sandbox })` to review the current changes on the same connection. Closing a connection leaves its sandboxes available for review.

There are also adapters for TanStack AI (`@ueberbrot/purgatory/tanstack-ai`) and Pi Durable (`@ueberbrot/purgatory/pi-durable`), and [a package for Effect](https://www.npmjs.com/package/@ueberbrot/purgatory-effect). Read [Scripts and TypeScript](https://ueberbrot.github.io/purgatory/docs/programs/#typescript).

Purgatory is licensed under the ISC License, without warranty. The file `NOTICE` lists third-party code.
