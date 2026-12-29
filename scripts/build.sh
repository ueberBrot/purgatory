#!/bin/sh
# Builds Purgatory to the path that comes first. The rest goes to `blood build`.
set -eu
program=$1
shift
cd "$(dirname "$0")/.."
blood build purgatory.main "$@" -o "$program"

# macOS lets a program make virtual machines only when it is signed with that wish.
if [ "$(uname)" = Darwin ]; then
  codesign --sign - --force --entitlements packages/microvm/entitlements.plist "$program"
fi
