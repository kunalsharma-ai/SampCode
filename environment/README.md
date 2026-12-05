# environment/

One settings file per compose service: `environment/<service>.env`, read by that service only
(`env_file` in `docker-compose.yml` and `docker-compose.prod.yml`). The `.env` files hold database
passwords, so they are ignored by git and never go into an image; only the `.env.example` files are
in the repository.

Make them on the server (or for a local trial) with:

```bash
STUDIO_DOMAIN=app.example.com RUNTIME_DOMAIN=survey.example.com CAPI_DOMAIN=capi.example.com \
  infra/scripts/init-env.sh
```

It copies each `.env.example` that has no `.env` yet, fills in the domains, and puts one new random
root password and one new random app password in every file that needs them (the app password is the
same in `mongo.env`, `api.env`, `worker.env`, `migrate.env` and `backup.env`). It never overwrites a
file that exists.

| File                | Service         | What is in it                                                       |
| ------------------- | --------------- | ------------------------------------------------------------------- |
| `samp-intel-ai.env` | gateway (nginx) | The three domains it routes                                         |
| `mongo.env`         | MongoDB         | Root user and app user, created on the first start only             |
| `migrate.env`       | migrate job     | How to reach the database                                           |
| `api.env`           | API             | Database, web addresses, production switches, optional run settings |
| `worker.env`        | worker          | The same as the API, without the HTTP-only settings                 |
| `backup.env`        | backups         | Database, how often to back up and how many archives to keep        |

No API key goes in any of them (ADR 0043): Claude, email, Twilio, S3, SampAudience and the rest are
entered in the studio under Settings → Integrations. The secrets SampCode needs for itself are made on
the first start. `studio`, `runtime`, `capi` and `app-key` need no settings, so they have no file.
