#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

bun poc/migrate.mjs "$MIGRATION_DATABASE_URL"
exec bash scripts/wrangler-dev.sh
