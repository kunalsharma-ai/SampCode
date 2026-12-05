#!/usr/bin/env bash
# A MongoDB for development and `pnpm check` on this machine, at localhost:27017 (the DATABASE_URL in
# .env.example): a one-member replica set without a password, in a container named sampcode-dev-mongo.
# The compose stack publishes no port (ADR 0045), so it is not used for this.
#
#   scripts/dev-mongo.sh         start it (again)
#   docker rm -f sampcode-dev-mongo   remove it (the data volume sampcode-dev-mongo stays)
set -euo pipefail
name=sampcode-dev-mongo
if [ -z "$(docker ps -aq -f name="^${name}$")" ]; then
  # GLIBC_TUNABLES: mongod 8.0 will not start on Linux 6.19+/7.x kernels otherwise (SERVER-121912).
  docker run -d --name "$name" -p 127.0.0.1:27017:27017 -v "$name":/data/db -e GLIBC_TUNABLES=glibc.pthread.rseq=1 \
    mongo:8.0 --replSet rs0 --bind_ip_all >/dev/null
else
  docker start "$name" >/dev/null
fi
for _ in $(seq 1 30); do
  if docker exec "$name" mongosh --quiet --eval "try { rs.status().ok } catch (e) { rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] }).ok }" 2>/dev/null | grep -q 1; then
    echo "MongoDB is ready at mongodb://localhost:27017/zapx?directConnection=true"
    exit 0
  fi
  sleep 2
done
echo "MongoDB did not start: docker logs $name" >&2
exit 1
