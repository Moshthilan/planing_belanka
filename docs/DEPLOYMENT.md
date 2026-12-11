# Deploying to plan.belankatravels.com

Production runs on one Linux server with Docker: PostgreSQL, the API, and Caddy (which serves the
admin panel and gets the HTTPS certificate on its own). GitHub Actions builds the images and deploys
on every push to `main`.

## 1. Server

Any small VM works (1 vCPU / 1–2 GB RAM is plenty to start), for example Ubuntu 24.04 on DigitalOcean,
Hetzner, Lightsail or a local provider.

```bash
# On the server, as a sudo user
curl -fsSL https://get.docker.com | sh
sudo adduser --disabled-password --gecos "" deploy
sudo usermod -aG docker deploy
sudo mkdir -p /opt/belanka-plan && sudo chown deploy:deploy /opt/belanka-plan
# Firewall: allow SSH, HTTP and HTTPS only
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
```

## 2. DNS

At the DNS provider for `belankatravels.com`, add:

| Type | Name | Value |
|---|---|---|
| A | `plan` | the server's public IPv4 |
| AAAA | `plan` | the server's IPv6 (optional) |

Caddy requests the certificate the first time it starts, so DNS must point at the server first,
and ports 80 and 443 must be open.

## 3. Configuration on the server

```bash
sudo -iu deploy
cd /opt/belanka-plan
# Copy deploy/.env.example from the repo to .env, then fill it in:
nano .env
chmod 600 .env
```

- `IMAGE_PREFIX`: `ghcr.io/<github-owner>/<repo-name>`, lowercase (for example `ghcr.io/belanka/belanka-plan`).
- `POSTGRES_PASSWORD`, `JWT_SECRET`: run `openssl rand -hex 32` for each.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`: the first admin. It is created on first start only; change the password after signing in.

If the GitHub repository is private, its images are private too. Let the server pull them once with a
GitHub token that has only the `read:packages` scope:

```bash
echo <token> | docker login ghcr.io -u <github-user> --password-stdin
```

## 4. GitHub repository settings

**Settings → Secrets and variables → Actions**

| Kind | Name | Value |
|---|---|---|
| Secret | `DEPLOY_HOST` | server IP or host name |
| Secret | `DEPLOY_USER` | `deploy` |
| Secret | `DEPLOY_SSH_KEY` | a private key whose public key is in `/home/deploy/.ssh/authorized_keys` |
| Secret | `DEPLOY_KNOWN_HOSTS` | output of `ssh-keyscan <server>` |
| Variable | `DEPLOY_ENABLED` | `true` (deploys are skipped until this is set) |

Create a dedicated key pair for this: `ssh-keygen -t ed25519 -f belanka-deploy -C github-deploy`.

## 5. First deploy

Push to `main` (or run the **Deploy** workflow by hand). The workflow:

1. runs typecheck, tests and build,
2. builds `…-api` and `…-web` images and pushes them to GHCR, tagged `latest` and the commit SHA,
3. copies `docker-compose.prod.yml`, `deploy.sh` and `backup.sh` to `/opt/belanka-plan`,
4. runs `./deploy.sh <sha>`: pull, restart, wait for `/api/health`.

The API applies database migrations as it starts. Then open https://plan.belankatravels.com.

## Everyday operations

```bash
cd /opt/belanka-plan
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f api
./deploy.sh <older-commit-sha>        # roll back to an earlier build
cat .deployed-tag                     # what is running now
```

### Backups

```bash
crontab -e
15 2 * * * /opt/belanka-plan/backup.sh >> /opt/belanka-plan/backups/backup.log 2>&1
```

Backups are kept for 14 days in `/opt/belanka-plan/backups`. Copy them off the server as well
(for example `rclone` to S3 or Google Drive). Restore with:

```bash
gunzip -c backups/plan-YYYYMMDD-HHMMSS.sql.gz | docker compose -f docker-compose.prod.yml exec -T db psql -U plan -d plan
```

### Database changes

Change `apps/api/src/db/schema.ts`, run `npm run db:generate`, and commit the new file in
`apps/api/drizzle/`. CI fails if the schema and migrations are out of step.
