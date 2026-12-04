#!/usr/bin/env bash
# Sourced by backup.sh and restore.sh: when DATABASE_URL is not set, build it from the DB_* parts
# (DB_HOST, DB_USER, DB_PASSWORD, DB_NAME, DB_AUTH_SOURCE, DB_REPLICA_SET), like the API does
# (apps/api/src/database-url.ts). The parts are used as they are, so the password must be letters and
# digits only (openssl rand -hex 24), as environment/*.env.example asks.
if [ -z "${DATABASE_URL:-}" ] && [ -n "${DB_HOST:-}" ] && [ -n "${DB_USER:-}" ] && [ -n "${DB_PASSWORD:-}" ]; then
  DATABASE_URL="mongodb://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT:-27017}/${DB_NAME:-zapx}"
  q=()
  [ -n "${DB_AUTH_SOURCE:-}" ] && q+=("authSource=${DB_AUTH_SOURCE}")
  [ -n "${DB_REPLICA_SET:-}" ] && q+=("replicaSet=${DB_REPLICA_SET}")
  if [ "${#q[@]}" -gt 0 ]; then DATABASE_URL="${DATABASE_URL}?$(IFS='&'; echo "${q[*]}")"; fi
  export DATABASE_URL
fi
