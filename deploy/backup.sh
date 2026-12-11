#!/usr/bin/env bash
# Database backup:  ./backup.sh [label]     → backups/plan-<date>[-label].sql.gz
# Nightly, from root's crontab:
#   15 2 * * * /opt/belanka-plan/backup.sh >> /opt/belanka-plan/backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
KEEP_DAYS=$(grep -E '^KEEP_DAYS=' .env 2>/dev/null | cut -d= -f2- || true)
KEEP_DAYS=${KEEP_DAYS:-14}
FILE="backups/plan-$(date +%Y%m%d-%H%M%S)${1:+-$1}.sql.gz"
docker compose exec -T db pg_dump -U plan -d plan --clean --if-exists | gzip > "$FILE"
find backups -name 'plan-*.sql.gz' -mtime "+$KEEP_DAYS" -delete
echo "$FILE"
