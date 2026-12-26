#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

install=(node_modules/.bin/playwright install chromium-headless-shell)
if [ -n "${CI:-}" ]; then
  timeout 20 "${install[@]}" || "${install[@]}"
else
  "${install[@]}"
fi
