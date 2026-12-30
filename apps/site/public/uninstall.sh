#!/bin/sh
# Removes Purgatory, however you installed it.
#
#   curl -fsSL https://ueberbrot.github.io/purgatory/uninstall.sh | sh
#
# It keeps your sandboxes, logs, keys and settings. To delete them, too, without being asked again:
#
#   curl -fsSL https://ueberbrot.github.io/purgatory/uninstall.sh | sh -s -- --purge
#
# PURGATORY_INSTALL_DIR names the folder of Purgatory, if it isn't ~/.local/bin.

set -eu

say() {
  printf '%s\n' "$1"
}

main() {
  program=${PURGATORY_INSTALL_DIR:-$HOME/.local/bin}/purgatory

  if [ ! -e "$program" ] && [ ! -L "$program" ]; then
    program=$(command -v purgatory) || {
      say "There is no Purgatory in ${program%/*}, and your shell finds none."
      return
    }
  fi

  if "$program" --version </dev/null >/dev/null 2>&1; then
    "$program" uninstall "$@" </dev/null
    return
  fi

  # Only what installed a package can also remove it.
  case "$(readlink "$program" || true)" in
    *node_modules*)
      say "$program does not start. It belongs to a package, so remove that:"
      say "  npm uninstall --global @ueberbrot/purgatory    # or: bun remove --global @ueberbrot/purgatory"
      return 1
      ;;
  esac

  # Without the program, nobody else knows what belongs to it.
  rm -f "$program"
  say "Removed $program, which did not start."
  say "Your sandboxes, logs, keys and settings are still in ~/.purgatory. If you don't need them: rm -rf ~/.purgatory"
  say "If an agent uses Purgatory, remove it there, such as with: claude mcp remove --scope user purgatory"
}

# All of it is read before anything starts, also when the download of this script stops early.
main "$@"
