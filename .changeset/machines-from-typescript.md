---
"purgatory": patch
---

TypeScript apps can now use virtual machines: `createSandbox({ vm: true })`. `planMachines` tells what is missing, and `setUpMachines` gets it after the user agreed, with progress and a way to stop. The MCP client takes `vm: true`, too, and then has the tool `setup_vm`.
