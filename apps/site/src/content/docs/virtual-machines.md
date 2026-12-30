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
| Claude Code, Codex, and pi | Only those that you use on your Mac. See [Coding agents](#coding-agents) |

The preferred source for libkrun is Homebrew. If you have Homebrew without libkrun, Purgatory runs `brew install libkrun` for you, and Homebrew keeps it up to date. If you do not have Homebrew, if it has another version of libkrun, or if you add `--without-homebrew`, Purgatory downloads the same file itself. It compares the checksum of each file that it downloads itself.

If the setup stops before the end, start it again. It continues where it stopped.

The parts are in `~/.purgatory/vm` and need about 2 GB. To delete them, turn off all machines and run:

```sh
purgatory vm remove
```

Your sandboxes stay, and you can still review and accept their changes. To run a command in a sandbox with a machine again, you need the setup again. If Homebrew installed libkrun, remove it with `brew uninstall libkrun`.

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

`--allow`, `--key`, `--listen`, and `--env` work as they do [without a machine](../network/). One port of your Mac leads to one machine. If two machines get the same port with `--listen`, you reach the server that started first.

## Keep the machine on

A machine starts with a command and ends with it. To run several commands at once, or a server in the background, let the machine stay on:

```sh
purgatory vm start ID --allow npm --listen 3000
purgatory exec ID sh -c 'nohup npm run dev > dev.log 2>&1 &'
purgatory exec ID npm test
purgatory vm stop ID
```

Without an ID, `purgatory vm start` makes a new sandbox. Up to 32 commands can run at once.

Everything in the machine shares the options of `vm start`: the hosts, the ports, the keys, and the Codex login. You do not repeat them for `exec`. If a command asks for something that the machine does not have, Purgatory refuses the command and shows how to start the machine again with it.

If a command starts a server in the background, send the output of the server to a file, as in the example. Otherwise the server ends when it writes something after the command is gone. If you stop a command with Ctrl-C, its background processes stop too.

While the machine is on, you can look at the changes. To accept or discard them, turn the machine off first. `purgatory vm stop` ends everything that runs in the machine, and the files stay. A machine also turns off when you restart your Mac. If a script starts the machine, add `--with PID` with the number of its process. The machine then turns off when that process ends. `purgatory list` and `purgatory ui` show which machines are on.

## Coding agents

The setup looks for Claude Code, Codex, and pi on your Mac. It offers the same versions for Linux, from the makers of the agents. Then start an agent as you do [without a machine](../coding-agents/), and add `--vm`:

```sh
purgatory run --vm --auth codex codex
```

To choose the agents yourself, name them, or use `none`:

```sh
purgatory vm setup --agents codex,pi
```

If you update an agent on your Mac, run `purgatory vm setup` again. It offers the new version and removes the old one after the download.

## For agents

To give an agent sandboxes with a machine, add `--vm`:

```sh
purgatory mcp add claude --vm
```

If the parts are missing, the agent sees what they are. It can show you the list and do the setup after you agree. If you want coding agents in the machines, tell it which ones.

The agent can also let the machine stay on with the tool `start_vm`, for example to test against a server in the background. The machine then has what you allowed in `purgatory mcp add`. It turns off when the agent calls `stop_vm`, or when its connection to Purgatory ends.

## For scripts

```sh
purgatory vm setup --plan --json    # what is missing. This downloads nothing
purgatory vm setup --yes            # agree in advance
```

To agree only to the plan that you read, add `--digest` with the digest from the plan. Use the same `--agents` for both commands. If the plan is different by then, the setup stops with the code `not_agreed`.

From TypeScript, use [`planMachines` and `setUpMachines`](../programs/#virtual-machines).

## What is different in a machine

- Programs that you built or installed on macOS do not run in it. This includes native packages in `node_modules`, so install the packages of your project again.
- Without `purgatory vm start`, one command at a time runs in a machine. Purgatory refuses a second one with the code `still_running`.
- `--auth ssh`, `--macos-certificates`, and `--allow localhost` without a port do not work.
- As in a folder on your Mac, `README` and `readme` are the same file in the project.
- A machine gets 4 processors and 4 GB of memory.
