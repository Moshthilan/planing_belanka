#!/usr/bin/env bash
# Pull and start a version. Run on the server:  ./deploy.sh [image-tag]
# With no tag it uses "latest". To roll back, pass an older commit SHA.
set -euo pipefail
cd "$(dirname "$0")"

export IMAGE_TAG="${1:-${IMAGE_TAG:-latest}}"
COMPOSE="docker compose -f docker-compose.prod.yml"

echo "Deploying image tag: $IMAGE_TAG"
$COMPOSE pull api web
$COMPOSE up -d --remove-orphans

echo "Waiting for the API to report healthy..."
for i in $(seq 1 30); do
  if $COMPOSE exec -T api wget -qO- http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    echo "$IMAGE_TAG" > .deployed-tag
    docker image prune -f >/dev/null
    echo "Deployed $IMAGE_TAG"
    exit 0
  fi
  sleep 2
done

echo "API did not become healthy. Recent logs:" >&2
$COMPOSE logs --tail=80 api >&2
exit 1
