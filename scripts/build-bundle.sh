#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

stage="${1:?usage: $0 <stage>}"
bun run build
bash scripts/bundle.sh "$stage"
