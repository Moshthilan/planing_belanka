#!/usr/bin/env bash
# Nightly database backup. Add to cron on the server:
#   15 2 * * * /opt/belanka-plan/backup.sh >> /opt/belanka-plan/backups/backup.log 2>&1
# Restore:  gunzip -c backups/plan-XXXX.sql.gz | docker compose -f docker-compose.prod.yml exec -T db psql -U plan -d plan
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
KEEP_DAYS="${KEEP_DAYS:-14}"
FILE="backups/plan-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose -f docker-compose.prod.yml exec -T db pg_dump -U plan -d plan --clean --if-exists | gzip > "$FILE"
find backups -name 'plan-*.sql.gz' -mtime "+$KEEP_DAYS" -delete
echo "$(date -Is) wrote $FILE"
