# Purgatory

Purgatory runs commands and coding agents in a sandbox, on a copy of your project. Nothing changes until you accept.

> **Do not use Purgatory to contain hostile code.** It protects your project from an agent's mistakes, but a command in the sandbox can still read many of your other files. Nobody has reviewed the security of Purgatory or of [Blood](https://github.com/anomalyco/blood), the new language it is written in. Read [Limits](https://ueberbrot.github.io/purgatory/docs/limits/) first.
>
> Commands, settings, and file formats can still change between versions.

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

There are also adapters for TanStack AI (`@ueberbrot/purgatory/tanstack-ai`) and Pi Durable (`@ueberbrot/purgatory/pi-durable`), and [a package for Effect](https://www.npmjs.com/package/@ueberbrot/purgatory-effect). Read [Scripts and TypeScript](https://ueberbrot.github.io/purgatory/docs/programs/#typescript).

### MCP client

Your app can also use the tools and events that agents get over MCP. For that, install `@modelcontextprotocol/client@^2.6.0` too. This example prints the exit status of each command that ends in a sandbox:

```ts
import { connectPurgatoryMcp } from "@ueberbrot/purgatory/mcp";

await using reader = await connectPurgatoryMcp({ readOnly: true });
const exits = await reader.subscribe("sandbox.process_exited");
for await (const { data } of exits) {
  console.log(data.sandbox, data.status);
}
```

Without `readOnly`, the client can also run commands and accept changes. Read [MCP client](https://ueberbrot.github.io/purgatory/docs/programs/#mcp-client).

Purgatory is licensed under the ISC License, without warranty. The file `NOTICE` lists third-party code.
