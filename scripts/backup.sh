#!/usr/bin/env bash
# Nightly backup: database dump + encrypted document store.
# Usage (Docker): scripts/backup.sh  → writes ./backups/ivf-YYYYmmdd-HHMM.tar.gz
# Schedule with cron, e.g.:  15 2 * * *  cd /opt/ivf && ./scripts/backup.sh
# Copy backups OFF the server (e.g. encrypted cloud storage) and test restores regularly.
set -euo pipefail
cd "$(dirname "$0")/.."
STAMP=$(date +%Y%m%d-%H%M)
OUT=backups/ivf-$STAMP
mkdir -p "$OUT"
docker compose exec -T db pg_dump -U ivf -d ivf --format=custom > "$OUT/database.dump"
docker compose cp app:/data/storage "$OUT/storage"
tar -czf "$OUT.tar.gz" -C backups "ivf-$STAMP" && rm -rf "$OUT"
# Keep 30 days of local backups
find backups -name 'ivf-*.tar.gz' -mtime +30 -delete
echo "Backup written to $OUT.tar.gz"
# NOTE: documents inside the archive are AES-256-GCM encrypted; keep ENCRYPTION_KEY
# in a separate safe place — it is required to restore readable documents.
