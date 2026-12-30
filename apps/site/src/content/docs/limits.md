---
title: Limits
description: What a command in the sandbox can and cannot do, and which tools do not work.
---

**Do not use Purgatory to contain hostile code.** It protects your project from an agent's mistakes, but a command in the sandbox can still read many of your other files. Nobody has reviewed the security of Purgatory or of [Blood](https://github.com/anomalyco/blood), the new language it is written in.

Commands, settings, and file formats can still change between versions, and an update can break your scripts.

## What a command cannot do

- Write outside the copy, or outside the sandbox's own home and temp folders.
- Read your original project or other sandboxes.
- Read your keychains, `~/.ssh`, `~/.aws`, and the other paths in [secrets.blood](https://github.com/ueberBrot/purgatory/blob/main/apps/cli/src/sandbox/secrets.blood).
- Read untracked `.env`, `.env.*`, and `.envrc` files of the project. The copy leaves them out, except those in `node_modules`.
- Read a key or a login that you pass with `--key` or `--auth`.
- Read the environment variables of your shell, except a few such as `PATH` and those that you pass with `--env`.
- Reach a remote host or a local port that you did not allow.

## What a command can still do

- Read most other files in your account, such as `.env` files in other projects.
- Read each key and token that you pass to it with `--env`.
- Use a key or a login for any request to the hosts that it is for.
- Send all of this to any host that you allow.
- Read secrets in the git history of the project.
- With `--auth ssh`, read the repositories of the project's SSH remotes.
- With `--auth ssh-push`, push new branches without your review. A new branch can start your CI.
- Reach other websites on the same server as an allowed host.

On macOS, a command can also read the environment variables of your other processes. If Purgatory is killed with `SIGKILL`, the command can keep running.

On Linux, a command cannot see your `/run`, your `/tmp`, or Unix sockets (files that programs talk through) that existed when it started. If a command needs a file from `/tmp`, copy it into the project first. A command can still reach some sockets that programs make later.

## Projects that Purgatory refuses

- A git submodule that you open as the project, and a worktree with submodules
- A project on a different volume from `~/.purgatory`
- On Linux, a project mounted with `mount --bind`

## Windows

Purgatory does not run on Windows itself. Nobody has tested it in WSL2 yet. If you try it there, keep your project in the Linux file system, such as in `~/code`. Commands in the sandbox cannot see your Windows drives or start Windows programs.

## Tools that need help

| Tool | What to do |
| --- | --- |
| Python virtual environments | Make a new one in the sandbox, such as `python3 -m venv ~/venv` |
| `rustup` | Install toolchains outside the sandbox. Commands inside can use them |
| Signed commits | Your signing keys stay outside, so commits in the sandbox are unsigned |
| Git aliases and global git settings | Set them in the sandbox with `git config --global` |
| Git filters, such as `git-crypt` | Accept without `--branch` |

On macOS only:

| Tool | What to do |
| --- | --- |
| Apple's `clang`, `make`, and `python3` | They work, but start slower and print that they `couldn't create cache file`. You can ignore the message |
| Swift and Xcode | Build outside the sandbox |
| `tmux` and `script` | They do not work in the sandbox |
| New versions of `pip` | Use `uv`, or pass `--env PIP_USE_DEPRECATED=legacy-certs` |
| File watchers | Switch them to polling, such as with `--env CHOKIDAR_USEPOLLING=1` |
