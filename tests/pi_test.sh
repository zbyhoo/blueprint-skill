#!/usr/bin/env bash
# Use Pi's own loader and scripted model. Keep the user's Pi profile untouched.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export HOME="$tmp" PI_CODING_AGENT_DIR="$tmp/agent" PI_OFFLINE=1
cd "$tmp"
pi install "$root"
for skill in blueprint auto-blueprint execute-blueprint; do
  result="$(pi --offline --no-session --no-approve --no-mcp -e "$root/tests/pi_test.ts" \
    --model blueprint-test/local -p "/skill:$skill test argument")"
  if [[ "$result" != "loaded $skill" ]]; then
    echo "Unexpected reply for $skill: $result" >&2
    exit 1
  fi
done
