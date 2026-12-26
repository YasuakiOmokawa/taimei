#!/usr/bin/env bash
set -euo pipefail

bash scripts/build-bundle.sh production &
bundle=$!
[ -x /opt/google/chrome/chrome ] || node_modules/.bin/playwright install chromium-headless-shell
wait "$bundle"
exec node_modules/.bin/playwright test -c poc
