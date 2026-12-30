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
  folder=${PURGATORY_INSTALL_DIR:-$HOME/.local/bin}
  program=$folder/purgatory

  if [ ! -e "$program" ] && [ ! -L "$program" ]; then
    program=$(command -v purgatory) || {
      say "There is no Purgatory in $folder, and your shell finds none."
      return
    }
  fi

  if "$program" --version </dev/null >/dev/null 2>&1; then
    "$program" uninstall "$@" </dev/null
    return
  fi

  # Only what installed a package can also remove it.
  case "$(origin_of "$program")" in
    */Cellar/purgatory/*) remover="brew uninstall purgatory" ;;
    *node_modules*) remover="npm uninstall --global @ueberbrot/purgatory" ;;
    *) remover="" ;;
  esac

  if [ -n "$remover" ]; then
    say "$program does not start. It belongs to a package, so remove that with what installed it, such as:"
    say "  $remover"
    return 1
  fi

  # Without the program, nobody else knows what belongs to it.
  rm -f "$program"
  say "Removed $program, which did not start."
  say "Your sandboxes, logs, keys and settings are still in ~/.purgatory. If you don't need them: rm -rf ~/.purgatory"
  say "If an agent uses Purgatory, remove it there, such as with: claude mcp remove --scope user purgatory"
}

# Prints every path that the links lead to, and what a small script such as pnpm's starts.
origin_of() {
  at=$1
  steps=0

  while [ -L "$at" ] && [ "$steps" -lt 20 ]; do
    say "$at"
    to=$(readlink "$at")
    case "$to" in
      /*) at=$to ;;
      *) at=${at%/*}/$to ;;
    esac
    steps=$((steps + 1))
  done

  say "$at"

  if [ "$(head -c 2 "$at" 2>/dev/null)" = "#!" ]; then
    cat "$at"
  fi
}

# All of it is read before anything starts, also when the download of this script stops early.
main "$@"
