#!/usr/bin/env bash
set -euo pipefail

at() {
  printf 'AT %s %s\n' "$1" "$(date -u +%T.%N | cut -c1-12)"
}

at start
bash scripts/build-bundle.sh production &
bundle=$!
[ -x /opt/google/chrome/chrome ] || node_modules/.bin/playwright install chromium-headless-shell
at browser-installed
wait "$bundle"
at bundled
node_modules/.bin/playwright test -c poc
at done
