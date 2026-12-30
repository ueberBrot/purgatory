#!/bin/sh
set -eu

root=$(git rev-parse --show-toplevel 2>/dev/null) && cd "$root" || exit 0
[ -x node_modules/.bin/spock ] && [ -x node_modules/.bin/vp ] || exit 0
[ -n "$(git status --porcelain -- spec)" ] || exit 0

# Return a failure to the agent at most once per stop.
case $(cat) in
*'"stop_hook_active":true'* | *'"stop_hook_active": true'*) exit 0 ;;
esac

if ! output=$(node_modules/.bin/vp run spock 2>&1); then
	printf '%s\n' "$output" >&2
	exit 2
fi
