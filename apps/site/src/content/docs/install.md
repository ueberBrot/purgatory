---
title: Get started
description: Install Purgatory and run your first sandbox.
---

Purgatory runs on macOS 15 or later with Apple silicon. It also runs on Linux (ARM or x86) with glibc 2.34 or later and [bubblewrap](https://github.com/containers/bubblewrap) at `/usr/bin/bwrap`. On x86, it needs a processor with AVX2.

On Ubuntu and Debian, install bubblewrap first:

```sh
sudo apt install bubblewrap
```

Ubuntu 24.04 and some containers block bubblewrap. If that happens, Purgatory prints what to change.

## Install with the script

```sh
curl -fsSL https://ueberbrot.github.io/purgatory/install.sh | sh
```

The script downloads the latest release for your system, checks its checksum, and puts `purgatory` into `~/.local/bin`. If your shell does not find `purgatory`, the script prints the line that you need.

To update Purgatory, run the script again. It does nothing if you already have the latest release. To remove Purgatory, delete `~/.local/bin/purgatory`.

Two variables change what the script does:

| Variable | Meaning |
| --- | --- |
| `PURGATORY_INSTALL_DIR` | The folder for `purgatory` |
| `PURGATORY_VERSION` | The release to install, such as `0.1.0` |

Set them for `sh`, not for `curl`:

```sh
curl -fsSL https://ueberbrot.github.io/purgatory/install.sh | PURGATORY_VERSION=0.1.0 sh
```

## Install with npm

```sh
npm install --global @ueberbrot/purgatory    # or: bun add --global @ueberbrot/purgatory
```

The package picks the program for your system. It needs Node.js 22 or later.

You can also add it to one project. Then everyone who works on the project gets the same version:

```sh
npm install --save-dev @ueberbrot/purgatory
npx purgatory run npm test
```

The package also has a [TypeScript interface](../programs/#typescript).

## Build from source

You need [Blood](https://github.com/anomalyco/blood) 0.0.24. On Linux, you also need `clang` and `lld`.

1. Clone the repository:

   ```sh
   git clone https://github.com/ueberBrot/purgatory
   cd purgatory
   ```

2. If you do not have Blood 0.0.24, install it and add it to your `PATH`:

   ```sh
   .github/install-blood.sh ~/.local/share/blood-0.0.24
   export PATH="$HOME/.local/share/blood-0.0.24:$PATH"
   ```

3. Build Purgatory:

   ```sh
   mkdir -p ~/.local/bin
   blood pkg fetch
   blood build purgatory.main --release -o ~/.local/bin/purgatory
   ```

## Run your first sandbox

Go to your project folder and run a command in Purgatory:

```sh
cd ~/code/my-project
purgatory run npm test    # copy the project, and run the command in the copy
purgatory diff            # show what the command changed
purgatory accept          # copy the changes into the project
```

To delete the copy instead, run `purgatory discard`. To review all sandboxes in your terminal, run `purgatory ui`.

A command cannot reach the network until you allow its hosts. Here, the first `npm` stands for the npm registry:

```sh
purgatory run --allow npm npm install
```

Next, [use Purgatory with a coding agent](../coding-agents/) or read the [limits](../limits/).
