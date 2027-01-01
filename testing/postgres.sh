#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

runner_postgres=/usr/lib/postgresql
if [ -z "${CI:-}" ] || [ ! -d "$runner_postgres" ]; then
  docker compose up -d test_db --wait || (exec 3<>/dev/tcp/127.0.0.1/5436)
  exit
fi

major=$(sed -n 's/^ *image: postgres:\([0-9]*\).*/\1/p' docker-compose.yml | sort -u)
bin="$runner_postgres/$major/bin"
data=/dev/shm/taimei-postgres
"$bin/pg_isready" -q -h 127.0.0.1 -p 5436 && exit
"$bin/initdb" -D "$data" -U postgres -A trust -E UTF8 --locale=C.UTF-8 --no-sync >/dev/null
"$bin/pg_ctl" -D "$data" -l "$data/server.log" -w -o "-p 5436 -k /tmp -c fsync=off -c synchronous_commit=off -c full_page_writes=off" start >/dev/null
"$bin/createdb" -h 127.0.0.1 -p 5436 -U postgres taimei_test
"$bin/psql" -h 127.0.0.1 -p 5436 -U postgres -Atc "select 'PostgreSQL ' || current_setting('server_version')"
