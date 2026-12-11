# Deploying Belanka Plan

Same setup as the website (`tourism/docs/deploying.md`): a Git tag builds a Docker image in GitHub Actions, and the
VPS pulls that image. No source code or Node.js build runs on the server. The difference is that this app has a
PostgreSQL database, which runs next to it in Docker.

```
laptop ──git push tag──▶ GitHub ──Actions: typecheck + tests + build──▶ ghcr.io/<owner>/belanka-plan:vX.Y.Z
                                                                                   │ ./release.sh vX.Y.Z
browser ──HTTPS──▶ nginx (VPS, certbot) ──▶ 127.0.0.1:3300 ──▶ app container ──▶ db container (PostgreSQL 17)
                                                                (API + admin panel)   volume: pgdata
```

| File | Where it goes |
| --- | --- |
| `Dockerfile`, `.github/workflows/release.yml` | Used by GitHub Actions to build the image |
| `deploy/compose.yml`, `deploy/release.sh`, `deploy/backup.sh`, `deploy/restore.sh` | `/opt/belanka-plan/` on the VPS |
| `deploy/env.production.example` | Filled in as `/opt/belanka-plan/.env` on the VPS |
| `deploy/nginx/*.conf` | nginx on the VPS (step 3) |

## Database changes and migrations

- The schema is in `apps/api/src/db/schema.ts`. After changing it, run `npm run db:generate` and commit the new SQL
  file in `apps/api/drizzle/`. CI fails if the schema and the migrations don't match.
- Migrations are baked into the image and **run automatically when the app starts**. A release needs no manual
  database step.
- `release.sh` **backs up the database before every release**, so a bad migration can be undone with `restore.sh`.
- Keep migrations backward compatible where you can (add columns and tables; remove old ones in a later release).
  Then rolling back to the previous image keeps working without a restore.

## First deployment

### 1. Publish the first release (laptop)

```bash
cd planing_belanka/v
npm ci && npm run typecheck && npm test && npm run build     # must pass; Actions runs them again
git tag -a v1.0.0 -m "v1.0.0: first release"
git push origin main v1.0.0
```

In the repo's **Actions** tab, wait for **Release image** to go green (about 3–5 minutes). The image appears under
your GitHub profile → **Packages** as `belanka-plan`.

### 2. DNS and registry login

- DNS for `belankatravels.com`: add an **A record** `plan` → `72.61.190.107`.
- The VPS is already logged in to `ghcr.io` for the website. Check with
  `docker pull ghcr.io/<owner>/belanka-plan:v1.0.0`. If it says "denied", log in again with the `read:packages`
  token (the website's `docs/deploying.md`, step 2).

### 3. nginx and HTTPS (VPS)

```bash
# from the laptop
scp deploy/nginx/plan.belankatravels.com.conf root@72.61.190.107:/etc/nginx/sites-available/plan.belankatravels.com
scp deploy/nginx/plan-proxy.conf root@72.61.190.107:/etc/nginx/snippets/plan-proxy.conf
scp deploy/nginx/plan-login-limit.conf root@72.61.190.107:/etc/nginx/conf.d/plan-login-limit.conf

# on the VPS
ln -s /etc/nginx/sites-available/plan.belankatravels.com /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d plan.belankatravels.com      # once DNS points at the VPS
```

Port 3300 must be free on the VPS (`ss -ltnp | grep 3300`). If it isn't, use another one in both `.env`
(`APP_PORT`) and the nginx file.

### 4. Copy the files (laptop)

```bash
ssh root@72.61.190.107 'mkdir -p /opt/belanka-plan'
scp deploy/compose.yml deploy/release.sh deploy/backup.sh deploy/restore.sh root@72.61.190.107:/opt/belanka-plan/
scp deploy/env.production.example root@72.61.190.107:/opt/belanka-plan/.env
ssh root@72.61.190.107 'chmod 600 /opt/belanka-plan/.env && chmod +x /opt/belanka-plan/*.sh'
```

On the VPS, edit `/opt/belanka-plan/.env`:

- `PLAN_IMAGE=ghcr.io/<owner>/belanka-plan` (owner in lower case)
- `POSTGRES_PASSWORD` and `JWT_SECRET`: run `openssl rand -hex 32` for each
- `ADMIN_EMAIL` and `ADMIN_PASSWORD`: the first admin, created on first start only

### 5. Start (VPS)

```bash
cd /opt/belanka-plan
docker compose pull && docker compose up -d
docker compose logs -f app                           # "Created first admin user …", then listening
curl -fsS http://127.0.0.1:3300/api/health           # {"status":"ok","version":"v1.0.0"}
```

Open https://plan.belankatravels.com and sign in. Change the admin password (**Users → Edit**), then remove
`ADMIN_PASSWORD` from `.env`.

### 6. Nightly backups (VPS)

```bash
mkdir -p /opt/belanka-plan/backups
crontab -e
15 2 * * * /opt/belanka-plan/backup.sh nightly >> /opt/belanka-plan/backups/backup.log 2>&1
```

Backups are kept for `KEEP_DAYS` (14) days. Also copy them off the server now and then (for example with `rclone`).

## Releasing a new version

```bash
# laptop
git switch main && git pull
npm run typecheck && npm test && npm run build
git tag -a v1.1.0 -m "v1.1.0: <one line on what changed>"
git push origin main v1.1.0
# wait for Actions to go green, then on the VPS:
ssh root@72.61.190.107
cd /opt/belanka-plan && ./release.sh v1.1.0
```

`release.sh`:

1. sets `APP_VERSION` in `.env` and pulls the image (on failure it changes nothing),
2. backs up the database to `backups/plan-<date>-before-v1.1.0.sql.gz`,
3. restarts the app, which applies any new migrations,
4. waits until `/api/health` reports the new version. If that doesn't happen, it prints the logs and switches
   back to the old version.

Downtime is a few seconds. Versions follow `vMAJOR.MINOR.PATCH`.

### Rolling back

```bash
./release.sh v1.0.0                                          # any earlier tag; old images stay in the registry
./restore.sh backups/plan-20270105-101500-before-v1.1.0.sql.gz   # only if the newer version changed the data in a way the old one can't read
```

`restore.sh` asks for confirmation, saves the current data first, then restores.

### Changing `compose.yml`, the scripts or nginx

These aren't part of the image. Copy them again (step 4 or 3), then `docker compose up -d` or
`nginx -t && systemctl reload nginx`.

## Everyday commands (VPS)

```bash
cd /opt/belanka-plan
docker compose ps
docker compose logs -f app
docker compose exec db psql -U plan -d plan          # SQL console
ls -lh backups/
docker image prune -a --filter "until=720h"          # unused images older than 30 days
```

## Testing the image locally

```bash
docker compose up --build        # Postgres + the app, http://localhost:8080 (admin@example.com / ChangeMe123!)
```

The local build is for your machine's CPU. The VPS image is built by Actions for `linux/amd64`.
