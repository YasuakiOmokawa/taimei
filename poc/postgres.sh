#!/usr/bin/env bash
set -euo pipefail

bin=$(dirname "$(find /usr/lib/postgresql -name initdb | sort -V | tail -1)")
data=/dev/shm/taimei-postgres

"$bin/initdb" -D "$data" -U postgres -A trust -E UTF8 --locale=C.UTF-8 --no-sync >/dev/null
"$bin/pg_ctl" -D "$data" -l "$data/server.log" -w -o "-p 5436 -k /tmp -c fsync=off -c synchronous_commit=off -c full_page_writes=off" start >/dev/null
for database in taimei_test e2e_app e2e_auth; do
  "$bin/createdb" -h 127.0.0.1 -p 5436 -U postgres "$database"
done
