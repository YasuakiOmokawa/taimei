#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

bun scripts/web-domain-projects.ts
# get-exe-path は非対応の TypeScript の版のエラーも stdout に出す
tsc=$(node_modules/.bin/effect-tsgo get-exe-path) || {
  echo "$tsc" >&2
  case "$tsc" in
  *UnsupportedTargetPackageVersionError*) echo "typescript を node_modules/@effect/tsgo/README.md の Supported Package Versions の版へ、@effect/tsgo と一緒に上げる" >&2 ;;
  esac
  exit 1
}
"$tsc" --noEmit
"$tsc" --noEmit -p web
"$tsc" -b web/domain-projects/index.json
"$tsc" --noEmit -p e2e
