#!/usr/bin/env bash
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel)
TMP=${TMPDIR:-/tmp}
STATE=${TMP%/}/taimei-qa
PG=taimei-qa-pg
PG_URL=postgres://postgres:password@localhost:5446
APP_URL=http://localhost:3000
AUTH_ORIGIN=http://localhost:3110
NON_PRODUCTION=$ROOT/node_modules/@taimei-code/auth-client-non-production
# 3100・5435 は手元の ssh のトンネルが使う
PORTS=(3000 3110 5446)

wait_for() {
  for _ in $(seq 1 120); do
    curl -s -o /dev/null "$1" && return 0
    sleep 1
  done
  echo "$1 に届かない ($STATE の log を見る)" >&2
  exit 1
}

auth_compose() {
  TAIMEI_AUTH_URL=$AUTH_ORIGIN TAIMEI_AUTH_HOSTNAME=taimei-auth-qa TAIMEI_AUTH_COOKIE_DOMAIN='' \
    TAIMEI_AUTH_CONSUMER_ORIGINS=$APP_URL TAIMEI_AUTH_SECRET=qa-secret-for-testing-harness-32chars \
    TAIMEI_AUTH_APP_NAME=taimei \
    docker compose -p taimei-qa -f "$NON_PRODUCTION/compose.yml" -f - "$@" <<'YAML'
services:
  taimei-auth:
    ports:
      - "127.0.0.1:3110:3100"
YAML
}

APP_PID=$STATE/app.pid
pg_started=
auth_pid=

started_at_of() {
  ps -o lstart= -p "$1" 2>/dev/null | awk '{ $1 = $1; print }'
}

stop_app() {
  local pid started_at
  read -r pid started_at <"$APP_PID"
  if [ -n "$started_at" ] && [ "$(started_at_of "$pid")" = "$started_at" ]; then
    kill -- -"$pid" 2>/dev/null || true
    for _ in $(seq 1 30); do
      kill -0 -- -"$pid" 2>/dev/null || break
      sleep 1
    done
  fi
  rm -f "$APP_PID"
}

stop_started_unless_served() {
  [ $? -eq 0 ] && return
  [ -f "$APP_PID" ] && stop_app
  if [ -n "$auth_pid" ]; then
    wait "$auth_pid" 2>/dev/null || true
    auth_compose down -v >>"$STATE/auth-compose.log" 2>&1 || true
  fi
  [ -n "$pg_started" ] && docker rm -f "$PG" >/dev/null 2>&1
  return 0
}

serve() {
  if [ ! -f "$NON_PRODUCTION/compose.yml" ] || [ ! -f "$NON_PRODUCTION/service-key.env" ]; then
    echo "taimei-auth の compose の断片か service key の file が無い。root で bun install する (e2e/README.md の前提)" >&2
    exit 1
  fi
  for port in "${PORTS[@]}"; do
    if lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
      echo "port $port は使用中" >&2
      exit 1
    fi
  done
  mkdir -p "$STATE"
  trap stop_started_unless_served EXIT

  docker run -d --name "$PG" -e POSTGRES_PASSWORD=password -p 5446:5432 postgres:16.8-alpine3.21 >/dev/null
  pg_started=1
  auth_compose up -d --wait >"$STATE/auth-compose.log" 2>&1 &
  auth_pid=$!
  until docker exec "$PG" pg_isready -U postgres >/dev/null 2>&1; do sleep 1; done
  docker exec "$PG" psql -qU postgres -c 'CREATE DATABASE taimei'
  DATABASE_URL=$PG_URL/taimei bunx drizzle-kit migrate >"$STATE/migrate.log" 2>&1
  docker exec -i "$PG" psql -qU postgres -d taimei -v ON_ERROR_STOP=1 <"$ROOT/db/local-app-role.sql"

  bun run build >"$STATE/app.log" 2>&1
  wait "$auth_pid" || { echo "auth が起動しない ($STATE/auth-compose.log を見る。ghcr.io に docker login していない時は e2e/README.md の前提)" >&2; exit 1; }
  set -a
  . "$NON_PRODUCTION/service-key.env"
  set +a
  : "${AUTH_SERVICE_KEY:?$NON_PRODUCTION/service-key.env に AUTH_SERVICE_KEY が無い}"
  set -m
  PORT=3000 AUTH_URL=$AUTH_ORIGIN AUTH_SERVICE_URL=$AUTH_ORIGIN DATABASE_URL=postgres://taimei_app:taimei_app@localhost:5446/taimei \
    nohup bun run start >>"$STATE/app.log" 2>&1 &
  echo "$! $(started_at_of $!)" >"$APP_PID"
  set +m
  wait_for "$APP_URL/"
  trap - EXIT

  cat <<NEXT
ログイン: $APP_URL/dev-home を開き、開発用アカウントを押してから「アプリケーションに戻る」を押す (role は開発者ホームに出る)
定期処理: bun run qa:cron
log: $STATE/app.log
止める: bun run qa:down (taimei と taimei-auth の DB も消す)
NEXT
}

cron() {
  curl -sf -o /dev/null "$APP_URL/cdn-cgi/handler/scheduled?cron=17+*+*+*+*" || {
    echo "$APP_URL の定期処理を起こせない (bun run qa:serve で起動してから流す。失敗の中身は $STATE/app.log)" >&2
    exit 1
  }
  grep purge-departed "$STATE/app.log" | tail -n 5 | grep . || echo "purge-departed の行がまだ無い ($STATE/app.log を見る)" >&2
}

down() {
  if [ -f "$APP_PID" ]; then
    stop_app
  elif lsof -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1; then
    echo "port 3000 を qa:serve が起こしていない process が使っている。止めずに残す" >&2
  fi
  local out
  out=$(auth_compose down -v 2>&1) || { printf '%s\n' "$out" >&2; exit 1; }
  docker rm -f "$PG" >/dev/null 2>&1 || true
  rm -rf "$STATE"
}

case ${1:-} in
serve) serve ;;
cron) cron ;;
down) down ;;
*)
  echo "usage: $0 serve | cron | down" >&2
  exit 1
  ;;
esac
