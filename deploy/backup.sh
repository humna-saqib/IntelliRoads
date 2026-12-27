#!/bin/bash
# Copies the database and settings into ~/intelliroads-backups and keeps the newest 10.
set -euo pipefail
cd "$(dirname "$0")"
DEST="$HOME/intelliroads-backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DEST"
sudo docker compose exec -T app python - <<'PY'
import sqlite3
source, copy = sqlite3.connect("/state/intelliroads.db"), sqlite3.connect("/tmp/backup.db")
source.backup(copy)
copy.close()
source.close()
PY
sudo docker compose cp app:/tmp/backup.db "$DEST/intelliroads.db"
sudo docker compose cp app:/state/threshold_config.json "$DEST/" 2>/dev/null || echo "No saved settings yet."
ls -1dt "$HOME"/intelliroads-backups/* | tail -n +11 | xargs -r sudo rm -rf
echo "Backup saved in $DEST"
