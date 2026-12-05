#!/usr/bin/env bash
# Makes environment/<service>.env from each environment/<service>.env.example that has no .env yet.
#
#   STUDIO_DOMAIN=app.example.com RUNTIME_DOMAIN=survey.example.com CAPI_DOMAIN=capi.example.com \
#     infra/scripts/init-env.sh
#
# Fills in the domains (when given) and one new random MongoDB root password and one new random app
# password, the same app password in every file that needs it. Never overwrites an existing file, so
# it is safe to run again after an update adds a new service.
set -euo pipefail
cd "$(dirname "$0")/../../environment"
umask 077

root_password=$(openssl rand -hex 24)
app_password=$(openssl rand -hex 24)
# An app password that is already in use wins, so a new file matches the running database.
for f in mongo.env api.env worker.env migrate.env backup.env; do
  if [ -f "$f" ]; then
    existing=$(grep -E '^(MONGO_APP_PASSWORD|DB_PASSWORD)=.+' "$f" | head -1 | cut -d= -f2- || true)
    if [ -n "$existing" ]; then app_password=$existing; break; fi
  fi
done

made=()
for example in *.env.example; do
  target=${example%.example}
  [ -e "$target" ] && continue
  sed -e "s/^MONGO_INITDB_ROOT_PASSWORD=$/MONGO_INITDB_ROOT_PASSWORD=${root_password}/" \
    -e "s/^MONGO_APP_PASSWORD=$/MONGO_APP_PASSWORD=${app_password}/" \
    -e "s/^DB_PASSWORD=$/DB_PASSWORD=${app_password}/" \
    -e "s/app\.example\.com/${STUDIO_DOMAIN:-app.example.com}/g" \
    -e "s/survey\.example\.com/${RUNTIME_DOMAIN:-survey.example.com}/g" \
    -e "s/capi\.example\.com/${CAPI_DOMAIN:-capi.example.com}/g" \
    "$example" > "$target"
  chmod 600 "$target"
  made+=("environment/$target")
done

if [ "${#made[@]}" -eq 0 ]; then
  echo "Every environment/*.env file already exists; nothing changed."
else
  printf 'Made %s\n' "${made[@]}"
  if [ -z "${STUDIO_DOMAIN:-}" ]; then
    echo "The domains are still the example.com placeholders: edit samp-intel-ai.env, api.env and worker.env."
  fi
fi
