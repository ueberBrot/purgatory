---
title: Allow hosts, ports, and keys
description: Allow the hosts, ports, keys, logins, and variables a command needs.
---

A command cannot reach any host or local port until you allow it. After the command ends, Purgatory names each host that it blocked:

```text
purgatory: Blocked registry.npmjs.org.
   fix: To allow it: --allow npm
```

## Hosts

To allow more than one host, repeat `--allow`:

| `--allow` | What the command can reach |
| --- | --- |
| `example.com`, `*.example.com` | This host, or all hosts under it |
| `npm`, `python`, `rust`, `go` | The package registry of this language |
| `claude`, `codex`, `github` | The hosts of this service |
| `internet` | All public hosts |
| `localhost:3000` | This port on your machine |
| `localhost` | On macOS, all ports on your machine, such as those of your databases |

[allowlist.blood](https://github.com/ueberBrot/purgatory/blob/main/packages/gateway/allowlist.blood) lists the hosts of each group. You cannot allow IP addresses.

These options apply to one command only. If you run another command with `purgatory exec`, pass them again.

A command can send any data that it can read to any host that you allow. Allow only the hosts that it needs.

### If an allowed host does not work

If an allowed host does not answer, Purgatory tells you after the command ends:

```text
purgatory: example.com can't be reached: it doesn't answer.
   fix: Check your network, and that the host is up.
```

- Use `https://`. Plain `http://` does not work.
- Make sure that the program uses the variable `HTTPS_PROXY`. curl, git, npm, and the `fetch` of Node.js 24 or later do.
- For a host behind a VPN, allow its exact name. A wildcard or `internet` does not include it.
- If a program on macOS reports a certificate error, add `--macos-certificates`. With this option, macOS also fetches URLs that certificates name. These requests go around the sandbox and your allowed hosts.

## Keys and tokens

With `--key`, a command can use an API key or a token without seeing it. Store the key once, and then pass its name:

```sh
purgatory key set OPENAI_API_KEY    # asks for the key
purgatory run --key OPENAI_API_KEY npm run evals
```

In the sandbox, the variable `OPENAI_API_KEY` holds a placeholder. When the command sends it to `api.openai.com`, Purgatory replaces it with the real key. The placeholder is worth nothing anywhere else.

Purgatory knows the hosts of these keys, and allows them:

`ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `CODEX_API_KEY`, `DEEPSEEK_API_KEY`, `GEMINI_API_KEY`, `GH_TOKEN`, `GITHUB_TOKEN`, `GROQ_API_KEY`, `MISTRAL_API_KEY`, `NPM_TOKEN`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `XAI_API_KEY`

For any other key, name its hosts:

```sh
purgatory run --key MY_TOKEN@api.example.com,files.example.com npm test
```

Purgatory puts a key into the headers that services usually read it from, such as `Authorization` and `X-Api-Key`. If your service has a header of its own, name it after the key. The key then goes into no other header:

```sh
purgatory run --key MY_TOKEN:X-Team-Key@api.example.com npm test
```

Purgatory keeps stored keys in `~/.purgatory/keys`, as files that only your user can read. Commands in the sandbox cannot read them. `purgatory key list` shows the names, and `purgatory key remove NAME` deletes a key. If you set the variable in your shell, Purgatory uses that value first. On macOS, a command can read the variables of your other programs, so a stored key is safer.

A command can still use the key for any request to its hosts. If a key can delete things there, so can the command. Give the key only the permissions that the command needs.

### If a key does not work

- The program must send the key in a header. Purgatory does not replace it in a URL or in the body of a request.
- If the service reads the key from an unusual header, name that header, as in `--key MY_TOKEN:X-Team-Key@api.example.com`.
- To change the header, Purgatory reads the requests to the hosts of the key. For that, it gives the command a certificate of its own in `SSL_CERT_FILE` and similar variables. A program that brings its own list of certificates refuses it.
- The program must support TLS 1.3. The `python3` of macOS does not.
- If nothing helps, pass the key itself with `--env MY_TOKEN`. Then the command can read it.

## Dev servers

To open a dev server from the sandbox in your browser, let the command listen on its port:

```sh
purgatory run --listen 3000 npm run dev
```

On Linux, each command has its own localhost, so tests that start servers work without options. On macOS, the command shares your localhost, and such tests need `--allow localhost`. If a server on macOS listens on all addresses, other devices on your network can reach it.

## Git with SSH

With `--auth ssh`, git can fetch from the SSH remotes of your project. Your keys stay outside the sandbox:

```sh
purgatory run --auth ssh git fetch
```

In the sandbox, `ssh` cannot ask you for a passphrase or about a new host. If your key has a passphrase, add the key to your SSH agent first. If the host is new, connect to it once outside Purgatory.

With `--auth ssh-push`, git can also push new branches, and push to them again. Purgatory refuses pushes to branches that the sandbox did not make, such as `main`. It also refuses tags and deletions.

A push goes out without your review, and a new branch can start your CI. To review first, use [`purgatory accept --branch`](../review/#keep-commits) and push from your project.

For `https://` remotes on GitHub, or for `gh`, use a token:

```sh
purgatory key set GH_TOKEN
purgatory run --allow github --key GH_TOKEN sh -c 'gh auth setup-git && git fetch'
```

Any command in the sandbox can use this token. Make a [fine-grained token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) for one repository.

## Environment variables

A command does not see the variables of your shell. Pass the ones that it needs:

```sh
purgatory run --env CI=1 --env MY_TOKEN npm test    # MY_TOKEN keeps your value
```

A command can read each variable that you pass this way. For keys, use [`--key`](#keys-and-tokens). For the logins of coding agents, see [Use a coding agent](../coding-agents/).
