#!/bin/bash
# Writes the replica set key file once (members of a replica set with passwords need one) into the
# mongokey volume, then hands over to the official entrypoint.
set -euo pipefail
if [ ! -s /key/keyfile ]; then
  head -c 756 /dev/urandom | base64 -w0 > /key/keyfile
fi
chmod 400 /key/keyfile
chown 999:999 /key/keyfile
exec docker-entrypoint.sh "$@"
