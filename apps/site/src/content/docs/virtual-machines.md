---
title: Use a virtual machine
description: Run commands in a Linux virtual machine instead of the sandbox of macOS.
---

On a Mac with Apple silicon, a sandbox can be a small Linux virtual machine. Commands run there on the copy of your project, and you review and accept the changes as usual. Use it for a command that needs Linux, or that installs system packages.

Virtual machines are optional. Without `--vm`, Purgatory uses the sandbox of macOS and needs none of this. On Linux and on Intel Macs, there are no virtual machines yet.

## Set it up

```sh
purgatory vm setup
```

Purgatory first lists each part with its source, size, and license. It downloads nothing before you agree. You need these parts only once for all projects:

| Part | What it is for |
| --- | --- |
| [libkrun](https://github.com/containers/libkrun) | Runs the virtual machines |
| libkrunfw | The Linux kernel, made for libkrun |
| Debian | The system in the machine, from the official Debian image |
| Node.js | From nodejs.org |
| Debian packages | git, Python, a C compiler, and other tools |

The preferred source for libkrun is Homebrew. If you have Homebrew without libkrun, Purgatory runs `brew install libkrun` for you, and Homebrew keeps it up to date. If you do not have Homebrew, if it has another version of libkrun, or if you add `--without-homebrew`, Purgatory downloads the same file itself. It compares the checksum of each file that it downloads itself.

If the setup stops before the end, start it again. It continues where it stopped.

## Run a command

```sh
purgatory run --vm npm test
```

All later commands in this sandbox run in the same machine, without `--vm`:

```sh
purgatory exec ID npm run build
```

You can become root in the machine with `sudo`. For example, install a package:

```sh
purgatory run --vm --allow deb.debian.org sh -c 'sudo apt-get update && sudo apt-get install -y postgresql'
```

The package stays in this sandbox. It is gone when you accept or discard the sandbox.

`--allow`, `--key`, `--listen`, and `--env` work as they do [without a machine](../network/).

## For agents

To give an agent sandboxes with a machine, add `--vm`:

```sh
purgatory mcp add claude --vm
```

If the parts are missing, the agent sees what they are. It can show you the list and do the setup after you agree.

## For scripts

```sh
purgatory vm setup --plan --json    # what is missing. This downloads nothing
purgatory vm setup --yes            # agree in advance
```

To agree only to the plan that you read, add `--digest` with the digest from the plan. If the plan is different by then, the setup stops with the code `not_agreed`.

## What is different in a machine

- Programs that you built or installed on macOS do not run in it. This includes native packages in `node_modules`, so install the packages of your project again.
- Coding agents are not installed in it.
- One command at a time runs in a machine. Purgatory refuses a second one with the code `still_running`.
- `--auth ssh`, `--macos-certificates`, and `--allow localhost` without a port do not work.
- As in a folder on your Mac, `README` and `readme` are the same file in the project.
- A machine gets 4 processors and 4 GB of memory.
