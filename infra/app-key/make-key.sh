#!/bin/sh
# Leaves an existing key alone. The API and worker run as uid 1000 (node) and read it read-only.
set -e
test -s /key/secrets_key || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > /key/secrets_key
chmod 400 /key/secrets_key
chown 1000:1000 /key/secrets_key
