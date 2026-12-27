#!/bin/sh
# Removes Purgatory, however you installed it.
#
#   curl -fsSL https://ueberbrot.github.io/purgatory/uninstall.sh | sh
#
# It keeps your sandboxes, logs and settings. To delete them, too:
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

  if [ ! -e "$program" ]; then
    program=$(command -v purgatory) || {
      say "There is no Purgatory in ${program%/*}, and your shell finds none."
      return
    }
  fi

  if "$program" --version </dev/null >/dev/null 2>&1; then
    "$program" uninstall "$@" </dev/null
    return
  fi

  # Without the program, nobody else knows what belongs to it.
  rm -f "$program"
  say "Removed $program, which did not start."
  say "To delete your sandboxes, logs and settings, too: rm -rf ~/.purgatory"
  say "If an agent uses Purgatory, remove it there, such as with: claude mcp remove --scope user purgatory"
}

# All of it is read before anything starts, also when the download of this script stops early.
main "$@"
