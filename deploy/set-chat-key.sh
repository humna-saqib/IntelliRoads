#!/bin/bash
# Saves the AI key of the traffic assistant in deploy/.env and restarts only the app.
# The key is typed or pasted here, so it is not in the shell history or the process list.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

if [ ! -f .env ]; then
    echo "There is no deploy/.env yet. Run ./setup.sh first."
    exit 1
fi
KEY=
read -rsp "Paste the Groq API key and press Enter (it stays hidden): " KEY || true
echo
KEY=$(printf '%s' "$KEY" | tr -d '[:space:]')
if ! [[ $KEY =~ ^[A-Za-z0-9._-]{20,200}$ ]]; then
    echo "This does not look like an API key. Nothing changed."
    exit 1
fi

umask 077
NEW=$(mktemp --suffix=.local .env.XXXXXX)   # git ignores *.local
trap 'rm -f "$NEW"' EXIT
grep -vE '^[[:space:]]*(export[[:space:]]+)?GROQ_API_KEY[[:space:]]*=' .env > "$NEW" || [ $? -eq 1 ]
printf 'GROQ_API_KEY=%s\n' "$KEY" >> "$NEW"
chmod 600 "$NEW"
[ "$(id -u)" -ne 0 ] || chown --reference=.env "$NEW"
mv "$NEW" .env
echo "The key is saved in deploy/.env."

unset GROQ_API_KEY KEY   # a value in the shell would win over the one in .env
sudo docker compose up -d --no-deps --no-build app
echo "The app restarted with the new key. It needs about a minute to start."
