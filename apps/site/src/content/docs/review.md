---
title: Review and accept changes
description: See what changed, then accept all, some, or none of the changes.
---

Commands in a sandbox work on a copy. Your project does not change until you accept.

## See what changed

```sh
purgatory diff              # the list of changes, and a patch
purgatory diff --list       # only the list
purgatory diff src/app.ts   # only this file or folder
```

The list also shows files that git ignores. It marks new symlinks, new programs, and changed file modes.

In a terminal, the output has colors. To turn them off, set `NO_COLOR=1`. Files and pipes always get plain text.

## Accept or discard

```sh
purgatory accept            # copy all changes into the project
purgatory accept src docs   # copy only these, and keep the sandbox
purgatory discard           # delete the copy
```

After you accept all changes, Purgatory deletes the sandbox. If the sandbox still holds commits on other branches or tags, or in stashes, Purgatory keeps it.

If a file or a commit in the sandbox changes after you ran `purgatory diff`, `purgatory accept` copies nothing. Run `purgatory diff` again, then accept. If you never ran `purgatory diff`, Purgatory skips this check.

## If you edited the project too

If you changed the same files in your project after Purgatory made the copy, `purgatory accept` copies nothing and lists them. To merge both sides line by line, run:

```sh
purgatory accept --merge
```

If the two sides conflict, for example because both changed the same line, Purgatory still copies nothing.

## Keep commits

Git works in the sandbox with your name and email. A plain `purgatory accept` brings commits back as changed files. To keep them as commits, put them on a branch of your project:

```sh
purgatory accept ID --branch feat/login
git merge feat/login
```

Purgatory makes the branch. If the branch exists, Purgatory merges into it. Uncommitted changes become one more commit. Your files and your current branch stay as they are.

`purgatory diff` shows only the end result, not what each commit did. For example, one commit can add a file and the next one can delete it. To read every commit, run `purgatory exec ID git log -p`. If you read only the diff, add `--only-tip`. Purgatory then refuses a branch with more than one new commit, or with a file that the diff has no patch for.

The branch does not get files that git ignores. Purgatory lists them, and deletes them with the sandbox. If you need them, copy them first with `purgatory accept ID FILE`.

Only the current branch of the sandbox comes back. Other branches and stashes stay in the sandbox, and `purgatory discard` deletes them.

## What is never copied back

- The `.git` folder, with its hooks and settings
- Env files that the copy left out, such as an untracked `.env`
- Purgatory itself, if it is installed in the project
- [Secret paths](../limits/#what-a-command-cannot-do) that the copy left out

## Accept without a review

With `--accept`, Purgatory accepts all changes when the command succeeds:

```sh
purgatory run --accept --allow npm npm update
```

Use it only for commands that you trust. If the command adds a script to `package.json`, that script runs outside the sandbox the next time you use it.

## Several sandboxes

Each `purgatory run` makes a new sandbox. To run another command in an old one, use its ID:

```sh
purgatory list
purgatory exec ID npm run build
```

The first characters of an ID are enough. If the project has only one sandbox, you can leave the ID out of `diff`, `accept`, and `discard`.

## Dashboard

`purgatory ui` shows all sandboxes in your terminal, with their changes and logs.

| Key | What it does |
| --- | --- |
| `enter`, `esc` | Open, and go back |
| `o` | Show the log |
| `a`, `f` | Accept all changes, or only the chosen file |
| `b` | Accept into the branch `purgatory/ID` |
| `d` | Discard the sandbox |
| `m` | Turn off its [virtual machine](../virtual-machines/#keep-the-machine-on) |
| `?` | Show all keys |

![The dashboard in the theme "blood", with white letters and a red frame on black](../../assets/screenshots/dashboard-blood.png)

The picture shows the theme `blood`. To use it, run `purgatory ui --theme blood`.
