#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

DATABASE_URL=$MIGRATION_DATABASE_URL bunx drizzle-kit migrate
psql -q "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -f db/local-app-role.sql
exec bash scripts/wrangler-dev.sh
