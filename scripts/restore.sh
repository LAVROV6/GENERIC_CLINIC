#!/usr/bin/env bash
# Restore a backup produced by backup.sh:  scripts/restore.sh backups/ivf-YYYYmmdd-HHMM.tar.gz
set -euo pipefail
ARCHIVE=${1:?usage: restore.sh <archive.tar.gz>}
TMP=$(mktemp -d)
tar -xzf "$ARCHIVE" -C "$TMP"
DIR=$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1)
read -r -p "This REPLACES the current database and documents. Type RESTORE to continue: " ok
[ "$ok" = "RESTORE" ] || exit 1
docker compose exec -T db pg_restore -U ivf -d ivf --clean --if-exists < "$DIR/database.dump"
docker compose cp "$DIR/storage/." app:/data/storage
rm -rf "$TMP"
echo "Restore complete."
