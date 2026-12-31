#!/bin/sh
# Installs the latest release of Purgatory. To update it, run this again, or `purgatory upgrade`.
#
#   curl -fsSL https://ueberbrot.github.io/purgatory/install.sh | sh
#
# PURGATORY_INSTALL_DIR names another folder than ~/.local/bin.
# PURGATORY_VERSION names another release than the latest, such as 0.0.1.

set -eu

releases=https://github.com/ueberBrot/purgatory/releases

say() {
  printf '%s\n' "$1"
}

fail() {
  printf 'purgatory: %s\n' "$1" >&2
  exit 1
}

get() {
  curl --proto '=https' --tlsv1.2 -fsSL --retry 3 "$@"
}

find_system() {
  case "$(uname -s)" in
    Darwin)
      # In a terminal that runs with Rosetta, `uname -m` says x86_64.
      [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] ||
        fail "Purgatory needs a Mac with Apple silicon."
      say macos-arm64
      ;;
    Linux)
      case "$(uname -m)" in
        aarch64 | arm64) say linux-arm64 ;;
        x86_64 | amd64)
          grep -qw avx2 /proc/cpuinfo ||
            fail "Purgatory needs a processor with AVX2."
          say linux-x86_64
          ;;
        *) fail "There is no Purgatory for this processor: $(uname -m)." ;;
      esac
      ;;
    MINGW* | MSYS* | CYGWIN*)
      fail "Purgatory does not run on Windows itself. Try it in WSL2."
      ;;
    *) fail "There is no Purgatory for this system: $(uname -s)." ;;
  esac
}

find_version() {
  if [ -n "${PURGATORY_VERSION:-}" ]; then
    say "${PURGATORY_VERSION#v}"
    return
  fi

  latest=$(get -o /dev/null -w '%{url_effective}' "$releases/latest") ||
    fail "GitHub did not tell the latest release. Try again later."

  case "$latest" in
    */tag/v*) say "${latest##*/tag/v}" ;;
    *) fail "There is no release yet." ;;
  esac
}

checksum() {
  if command -v sha256sum >/dev/null; then
    sha256sum "$1"
  else
    shasum -a 256 "$1"
  fi | cut -d ' ' -f 1
}

version_of() {
  "$1" --version </dev/null 2>/dev/null || true
}

main() {
  command -v curl >/dev/null || fail "This script needs curl."

  system=$(find_system)
  version=$(find_version)
  folder=${PURGATORY_INSTALL_DIR:-$HOME/.local/bin}
  { mkdir -p "$folder" && [ -w "$folder" ]; } 2>/dev/null ||
    fail "You can't write to $folder. Choose another folder with PURGATORY_INSTALL_DIR, or use sudo."
  folder=$(cd "$folder" && pwd)
  program=$folder/purgatory
  before=$(version_of "$program")

  if [ "$before" = "purgatory $version" ]; then
    say "Purgatory $version is already installed in $folder."
    after_install
    return
  fi

  # In the same folder, so that the last step replaces the program at once.
  temp=$(mktemp -d "$folder/.purgatory-XXXXXX")
  trap 'rm -rf "$temp"' EXIT
  trap 'exit 1' HUP INT TERM

  archive=purgatory-$system.tar.gz
  say "Downloading Purgatory $version for $system"
  get -o "$temp/$archive" "$releases/download/v$version/$archive" ||
    fail "Purgatory $version could not be downloaded."
  get -o "$temp/sums" "$releases/download/v$version/SHA256SUMS.txt" ||
    fail "The checksums of Purgatory $version could not be downloaded."

  expected=$(awk -v name="$archive" '$2 == name { print $1 }' "$temp/sums")
  [ "$(checksum "$temp/$archive")" = "${expected:-missing}" ] ||
    fail "The download does not have the checksum of the release. Nothing was installed."

  tar -xzf "$temp/$archive" -C "$temp" purgatory
  [ "$(version_of "$temp/purgatory")" = "purgatory $version" ] ||
    fail "Purgatory does not start here. It needs macOS 15, or Linux with glibc 2.34. Nothing was installed."
  mv -f "$temp/purgatory" "$program"

  case "$before" in
    "purgatory "*) say "Updated Purgatory from ${before#purgatory } to $version in $folder." ;;
    *) say "Installed Purgatory $version in $folder." ;;
  esac

  after_install
}

after_install() {
  if [ "${system%%-*}" = linux ] && [ ! -x /usr/bin/bwrap ]; then
    say "Purgatory also needs bubblewrap. On Ubuntu and Debian, run: sudo apt install bubblewrap"
  fi

  found=$(command -v purgatory || true)

  if [ -z "$found" ]; then
    say "Your shell does not find it yet. Put this line into ~/.zshrc or ~/.bashrc:"
    say "  export PATH=\"$folder:\$PATH\""
  elif ! [ "$found" -ef "$program" ]; then
    say "Your shell uses another Purgatory first: $found"
  fi
}

# All of it is read before anything starts, also when the download of this script stops early.
main
