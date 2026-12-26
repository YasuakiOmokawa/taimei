#!/usr/bin/env bash
set -uo pipefail

t() {
  local name=$1 started=$EPOCHREALTIME
  shift
  "$@" >"/tmp/$name.log" 2>&1
  local status=$?
  printf 'PROBE\t%s\t%s\t%s\texit=%s\n' "$RUNNER" "$name" "$(bc <<<"scale=2; ($EPOCHREALTIME - $started) / 1")" "$status"
  [ "$status" -eq 0 ] || tail -25 "/tmp/$name.log"
}

lscpu | grep -E 'Model name|^CPU\(s\)|Thread|Core|MHz'
free -g | sed -n 2p
df -h / /dev/shm | tail -2
getent hosts app.taimei-code.localhost || echo "localhost の下の名前を引けない"
nproc

t install bun install --frozen-lockfile --ignore-scripts
du -sh node_modules ~/.bun/install/cache | sed 's/^/SIZE\t/'
mv node_modules /tmp/node_modules-first
t install-warm bun install --frozen-lockfile --ignore-scripts
t pack bash -c "tar -I 'zstd -T0 -3' -cf /tmp/modules.tzst node_modules"
du -sh /tmp/modules.tzst | sed 's/^/SIZE\t/'
mv node_modules /tmp/node_modules-second
t unpack tar -I zstd -xf /tmp/modules.tzst
t postgres bash poc/postgres.sh

t audit bun run audit:high
t oxlint node_modules/.bin/oxlint --disable-nested-config --deny-warnings --report-unused-disable-directives
t biome node_modules/.bin/biome check .
git fetch -q --depth=1 origin main:refs/remotes/origin/main
t fallow env FALLOW_AUDIT_BASE=origin/main node_modules/.bin/fallow audit
tsc=$(node_modules/.bin/effect-tsgo get-exe-path)
t types-domain-files bun scripts/web-domain-projects.ts
t types-root "$tsc" --noEmit
t types-web "$tsc" --noEmit -p web
t types-domain "$tsc" -b web/domain-projects/index.json
t types-e2e "$tsc" --noEmit -p e2e
t bundle bash scripts/build-bundle.sh production
for workers in 3 4; do
  t "unit-$workers" node_modules/.bin/vitest run --maxWorkers="$workers" --reporter=json --outputFile="/tmp/unit-$workers.json"
done
python3 - <<'PY'
import json
d = json.load(open("/tmp/unit-3.json"))
files = sorted(((f["endTime"] - f["startTime"]) / 1000, f["name"].split("/taimei/taimei/")[-1]) for f in d["testResults"])
print("UNIT", d["numPassedTests"], "passed", d["numFailedTests"], "failed", "sum %.1fs" % sum(x for x, _ in files))
for seconds, name in files[-12:]:
    print("UNITFILE\t%.2f\t%s" % (seconds, name))
PY
if [ -n "${E2E_CHANNEL:-}" ]; then
  t browser true
else
  t browser node_modules/.bin/playwright install chromium-headless-shell
fi
export AUTH_BUNDLE=$PWD/.auth-bundle
for workers in 1 2 3; do
  t "e2e-$workers" env E2E_WORKERS="$workers" node_modules/.bin/playwright test -c poc
  grep -E '[0-9]+ (passed|failed|flaky)' "/tmp/e2e-$workers.log"
  psql -q -h 127.0.0.1 -p 5436 -U postgres -c 'DROP DATABASE e2e_app WITH (FORCE)' -c 'DROP DATABASE e2e_auth WITH (FORCE)' -c 'CREATE DATABASE e2e_app' -c 'CREATE DATABASE e2e_auth'
done
