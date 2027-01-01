#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

bunx drizzle-kit generate "$@"
printf '%s\n' drizzle/meta/*_snapshot.json | sed '$d' | xargs rm -f
bunx biome check --write drizzle/meta
