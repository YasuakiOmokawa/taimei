#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

base=$(git merge-base origin/main HEAD)
before=$(mktemp -d "${TMPDIR:-/tmp}/taimei-parity-base.XXXXXX")
trap 'rm -rf "$before"' EXIT

git archive "$base" -- . ':!repos' | tar -x -C "$before"
(cd "$before" && bun install --frozen-lockfile --ignore-scripts && bun run build)
bun install --frozen-lockfile --ignore-scripts
bun run build
bun scripts/public-parity.ts "$before/web/dist" web/dist
