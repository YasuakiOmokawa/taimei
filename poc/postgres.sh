#!/usr/bin/env bash
set -euo pipefail

bin=$(dirname "$(find /usr/lib/postgresql -name initdb | sort -V | tail -1)")
fast=(-c fsync=off -c synchronous_commit=off -c full_page_writes=off)

if [ -n "${POSTGRES_IMAGE:-}" ]; then
  docker run -d -p 5436:5432 -e POSTGRES_HOST_AUTH_METHOD=trust --tmpfs /var/lib/postgresql/data "$POSTGRES_IMAGE" "${fast[@]}" >/dev/null
  timeout 60 bash -c 'until "$0" -q -h 127.0.0.1 -p 5436; do sleep 0.1; done' "$bin/pg_isready"
else
  data=/dev/shm/taimei-postgres
  "$bin/initdb" -D "$data" -U postgres -A trust -E UTF8 --locale=C.UTF-8 --no-sync >/dev/null
  "$bin/pg_ctl" -D "$data" -l "$data/server.log" -w -o "-p 5436 -k /tmp ${fast[*]}" start >/dev/null
fi
for database in taimei_test e2e_app e2e_auth; do
  "$bin/createdb" -h 127.0.0.1 -p 5436 -U postgres "$database"
done
"$bin/psql" -h 127.0.0.1 -p 5436 -U postgres -Atc 'show server_version'
