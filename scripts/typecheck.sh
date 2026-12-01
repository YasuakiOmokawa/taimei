#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# get-exe-path は非対応の TypeScript の版のエラーも stdout に出す
tsc=$(node_modules/.bin/effect-tsgo get-exe-path) || { echo "$tsc" >&2; exit 1; }
"$tsc" --noEmit
"$tsc" --noEmit -p web
"$tsc" -b web/domain-projects/index.json
[ -d e2e/node_modules ] || { echo "e2e/node_modules が無い。npm ci --prefix e2e --ignore-scripts で e2e の依存を入れる" >&2; exit 1; }
"$tsc" --noEmit -p e2e
