#!/bin/bash
# Starts the site, or updates it to the newest code. Saved data stays.
set -euo pipefail
cd "$(dirname "$0")"

if sudo docker compose ps --status running --services 2>/dev/null | grep -qx app; then
    ./backup.sh
fi
git pull --ff-only
sudo docker compose build
sudo docker compose up -d
sudo docker image prune -f > /dev/null
sudo docker compose ps
