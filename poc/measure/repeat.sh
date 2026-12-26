#!/usr/bin/env bash
set -euo pipefail

usage="usage: $0 <owner/repo> <run id> <attempts, up to 50>"
repo="${1:?$usage}"
id="${2:?$usage}"
github_rerun_limit=50
attempts=$((${3:?$usage} < github_rerun_limit ? $3 : github_rerun_limit))

while :; do
  read -r status attempt conclusion < <(gh api "repos/$repo/actions/runs/$id" --jq '"\(.status) \(.run_attempt) \(.conclusion)"')
  if [ "$status" = completed ]; then
    echo "$(date +%T) run $id attempt $attempt $conclusion"
    [ "$attempt" -lt "$attempts" ] || exit 0
    gh api -X POST "repos/$repo/actions/runs/$id/rerun" >/dev/null
    sleep 25
  fi
  sleep 8
done
