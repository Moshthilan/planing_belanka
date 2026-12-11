#!/usr/bin/env bash
# Restore a backup made by backup.sh:  ./restore.sh backups/plan-20270101-021500.sql.gz
# Replaces the current database. Stops the app while restoring.
set -euo pipefail
cd "$(dirname "$0")"
FILE=${1:?usage: ./restore.sh backups/plan-XXXX.sql.gz}
[ -f "$FILE" ] || { echo "No such file: $FILE" >&2; exit 1; }
read -r -p "Replace the current database with $FILE? Type yes: " ok
[ "$ok" = "yes" ] || { echo "Cancelled."; exit 1; }
SAFETY=$(./backup.sh before-restore | tail -1)
echo "Current data saved to $SAFETY first."
docker compose stop app
gunzip -c "$FILE" | docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U plan -d plan
docker compose up -d app
echo "Restored $FILE. Check the app runs the version that matches this backup (APP_VERSION in .env)."
