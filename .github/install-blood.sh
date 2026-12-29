#!/bin/sh
# Puts the version of Blood that workspace.blood asks for into the folder $1.
set -eu
sums=$(cd "$(dirname "$0")" && pwd)/blood-checksums.txt
version=$(sed -n 's/.*toolchain: "\(.*\)".*/\1/p' workspace.blood)
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) system=macos-arm64 ;;
  Linux-aarch64) system=linux-arm64 ;;
  Linux-x86_64) system=linux-x86_64 ;;
  *) echo "Blood $version doesn't run on this system." >&2; exit 1 ;;
esac
archive=blood-$version-$system.tar.gz
from=https://github.com/anomalyco/blood/releases/download/v$version
mkdir -p "$1"
cd "$1"
curl -fsSL --retry 3 -O "$from/$archive"
# The sha256sum of macOS 15 doesn't check a list from a pipe.
sum="shasum -a 256"
command -v shasum > /dev/null || sum=sha256sum
# The list in this repository, because whoever replaces the archive of a release can replace the list beside it, too.
grep " $archive\$" "$sums" | $sum -c
tar -xzf "$archive"
rm "$archive"
