#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

entry=$(bun infra/stage-outputs.ts production | sed -n 's/^entry=//p')
rm -rf bundle
WRANGLER_SEND_METRICS=false node node_modules/wrangler/bin/wrangler.js deploy "$entry" --dry-run --outdir bundle
