#!/usr/bin/env bash
# Deploy a released version:  ./release.sh v1.2.0
# 1. Backs up the database (the new version may apply migrations when it starts).
# 2. Switches APP_VERSION in .env, pulls the image, restarts the app.
# 3. Waits until /api/health reports the new version; otherwise switches back to the old one.
set -euo pipefail
cd "$(dirname "$0")"

NEW=${1:?usage: ./release.sh vX.Y.Z}
[[ "$NEW" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Version must look like v1.2.0" >&2; exit 1; }
OLD=$(grep -E '^APP_VERSION=' .env | cut -d= -f2-)
PORT=$(grep -E '^APP_PORT=' .env | cut -d= -f2- || true)
PORT=${PORT:-3300}

set_version() { sed -i "s/^APP_VERSION=.*/APP_VERSION=$1/" .env; }
healthy() {
  for _ in $(seq 1 45); do
    curl -fsS "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q "\"$1\"" && return 0
    sleep 2
  done
  return 1
}

echo "==> $OLD → $NEW"
echo "==> Pull $NEW"
set_version "$NEW"
if ! docker compose pull app; then
  set_version "$OLD"
  echo "Pull failed (is the tag built? see GitHub Actions). Still on $OLD." >&2
  exit 1
fi

BACKUP=""
if docker compose ps --status running db 2>/dev/null | grep -q db; then
  echo "==> Back up the database"
  BACKUP=$(./backup.sh "before-$NEW" | tail -1)
  echo "    $BACKUP"
fi

echo "==> Restart (database migrations run as the app starts)"
docker compose up -d app
if healthy "$NEW"; then
  echo "==> $NEW is live: $(curl -fsS "http://127.0.0.1:$PORT/api/health")"
else
  echo "!! $NEW did not become healthy. Last logs:" >&2
  docker compose logs --tail=60 app >&2 || true
  echo "!! Rolling back to $OLD" >&2
  set_version "$OLD"
  docker compose up -d app
  if healthy "$OLD"; then
    echo "Back on $OLD." >&2
  else
    echo "!! $OLD is not healthy either. If $NEW changed the database, restore the backup:" >&2
    echo "   ./restore.sh $BACKUP" >&2
  fi
  exit 1
fi
