#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

bun run build &
build=$!
bun poc/migrate.mjs "$MIGRATION_DATABASE_URL"
wait "$build"
exec bash scripts/wrangler-dev.sh
