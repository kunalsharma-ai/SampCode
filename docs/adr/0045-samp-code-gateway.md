# 0045: The samp-code gateway, no published ports and per-service settings

Status: Accepted (2026-12-04). Amends ADR 0042 (Caddy and `.env.production` are replaced; the rest stands).
Renamed 2026-12-07: the project, gateway service and registry path were first called `samp-intel-ai`;
the product is SampCode, so they are `samp-code`.

## Context

The owner runs every project on the server the same way: no container publishes a port, one gateway
container per project is the only way in, and it is attached to a shared external Docker network,
`publicweb`, on which the server's own HTTPS proxy reaches each project's gateway. Images are built once,
pushed to the company registry and only pulled on the server. ADR 0042 had Caddy publish 80 and 443 and get
its own certificates, every service on one compose network, one `.env.production` for everything, and the
images built on the server.

## Decision

- **Project name `samp-code`.** The compose project is `samp-code`, and so is its gateway service:
  nginx (`infra/gateway`), which routes the three domains (`STUDIO_DOMAIN`, `RUNTIME_DOMAIN`, `CAPI_DOMAIN`)
  to the studio, the respondent runtime and the interviewer app, and every `/api/` request straight to the
  API. It listens on plain HTTP port 80 and is attached to `publicweb`, which is `external: true` and
  otherwise not described in the compose file: creating it, and the proxy on it that terminates HTTPS and
  forwards each domain to `samp-code:80`, belong to the server, not to this repository.
- **No published ports**, on any service, the gateway included. Local development reaches MongoDB through
  `scripts/dev-mongo.sh`, a separate container, instead of the compose stack.
- **A network per service, named after it.** A service joins the network of each service it calls: the API,
  worker, migrate job and backups join `mongo`; the studio, runtime and capi join `api`; the gateway joins
  `api`, `studio`, `runtime` and `capi`. `mongo`, `studio`, `runtime` and `capi` are `internal` (no route
  to the internet). `api` and `worker` are not, because the API and the worker call the integrations
  (Claude, email, Twilio, IPinfo, webhooks and vendor callbacks). The one-shot `app-key` service has no
  network at all.
- **Settings in `environment/<service>.env`**, one file per service that needs settings, from the committed
  `environment/<service>.env.example` files (`infra/scripts/init-env.sh` makes them with fresh passwords).
  The compose files have no `environment:` blocks and no `${...}` substitution. The rule of ADR 0043 is
  unchanged: only database connection settings and web addresses are in these files, never an API key.
  The apps connect with the `DB_*` parts (`apps/api/src/database-url.ts`), so the app password is a line
  of its own; the backup scripts build the same URL (`infra/scripts/db-url.sh`).
- **Images from the registry.** Every service has its own image,
  `registry.sampledge.com/samp-code/<service>:1.0.0`, including `mongo`, `backup`, `app-key` and the
  gateway, which carry their scripts and configuration, so the server needs nothing from the repository
  but the compose file and the `environment/` folder. The replica set key file is now written by the
  `mongo` image's entrypoint, so the separate `mongo-keyfile` service is gone.
- **`docker-compose.yml` builds, `docker-compose.prod.yml` only runs.** The production file is the same
  file without the `build:` lines; a test (`apps/api/test/security-fixes.test.ts`) fails when they differ.
- **Proxies in front of the API:** two (the HTTPS proxy on `publicweb` and the gateway), so
  `TRUST_PROXY_HOPS=2`. The gateway passes on the `X-Forwarded-Proto` the HTTPS proxy sends, so session
  cookies stay `Secure`, and appends to `X-Forwarded-For`.

## Consequences

- HTTPS certificates are no longer this repository's concern: the server's proxy on `publicweb` must have
  a certificate for each domain and send `X-Forwarded-Proto: https` and `X-Forwarded-For`.
- The compose project, and so its volume names, changed from `sampcode` to `samp-code`. No server ran
  the old file yet; a server that did would have to copy its volumes (`docker volume`) before switching.
- `docker compose up` with `docker-compose.yml` is no longer a quick local trial with open ports: it needs
  `publicweb` and a proxy on it, like the server. Day-to-day development uses `pnpm dev` and
  `scripts/dev-mongo.sh`.
- The image tag is fixed at `1.0.0`. A new release means a new tag in both compose files (or pushing over
  `1.0.0`, which makes rolling back harder).
