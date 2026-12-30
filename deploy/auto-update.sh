#!/bin/bash
# Updates the site to the newest merged code each time the server starts, and each night if no dashboard is open.
#   ./auto-update.sh on       start doing this
#   ./auto-update.sh off      stop doing this
#   ./auto-update.sh status   show the setting and the last result
# If the new version does not answer, the old one is put back and that version is not tried again.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

UNIT=/etc/systemd/system/intelliroads-auto-update.service
NIGHT=/etc/systemd/system/intelliroads-auto-update-night
NIGHT_TIME=${NIGHT_TIME:-22:00 UTC}
STATE=${STATE:-$HOME/.intelliroads-auto-update}   # last commit tried, and how it went
TRIES=${TRIES:-36}                                # 5 seconds apart

result() { printf '%s %s\n' "$1" "$2" > "$STATE"; echo "$2"; }

answers() {
    local i
    for ((i = 0; i < TRIES; i++)); do
        sudo docker compose exec -T app python -c \
            'import urllib.request as u; u.urlopen("http://localhost:8000/health", timeout=4)' > /dev/null 2>&1 && return 0
        sleep "${PAUSE:-5}"
    done
    return 1
}

run() {
    local new now tried part
    git fetch -q origin main || { echo "No connection to GitHub. The site stays as it is."; return 0; }
    new=$(git rev-parse origin/main)
    now=$(git rev-parse HEAD)
    tried=$(cut -d' ' -f1 "$STATE" 2> /dev/null || true)
    if [ "$new" = "$now" ] || [ "$new" = "$tried" ]; then
        echo "Nothing new."
        return 0
    fi
    answers || true   # let the site finish starting, so the backup works
    for part in app web; do
        sudo docker tag "intelliroads-$part:latest" "intelliroads-$part:previous"
    done
    if ! ./update.sh; then
        # The containers change only after a good build, so the old version may still be running.
        put_back "$new" "Update to ${new:0:7} failed."
    elif answers; then
        result "$new" "Updated to ${new:0:7} on $(date '+%Y-%m-%d %H:%M')."
    else
        put_back "$new" "Version ${new:0:7} did not answer."
    fi
}

put_back() {
    local part
    for part in app web; do
        sudo docker tag "intelliroads-$part:previous" "intelliroads-$part:latest"
    done
    sudo docker compose up -d --no-build
    result "$1" "$2 The old version was put back on $(date '+%Y-%m-%d %H:%M')."
    return 1
}

case "${1:-status}" in
run) run ;;
night)  # run by the timer
    open=$(sudo ./auto-stop.sh dashboards)
    if [ "$open" -gt 0 ]; then
        echo "A dashboard is open. The site stays as it is."
    else
        run
    fi
    ;;
on)
    sudo tee "$UNIT" > /dev/null <<UNITFILE
[Unit]
Description=Update IntelliRoads when the server starts
After=network-online.target docker.service
Wants=network-online.target
[Service]
Type=oneshot
User=$USER
ExecStart=/bin/bash $PWD/auto-update.sh run
TimeoutStartSec=45min
[Install]
WantedBy=multi-user.target
UNITFILE
    sudo tee "$NIGHT.service" > /dev/null <<UNITFILE
[Unit]
Description=Update IntelliRoads at night when no dashboard is open
[Service]
Type=oneshot
User=$USER
ExecStart=/bin/bash $PWD/auto-update.sh night
TimeoutStartSec=45min
UNITFILE
    sudo tee "$NIGHT.timer" > /dev/null <<UNITFILE
[Unit]
Description=Update IntelliRoads each night
[Timer]
OnCalendar=*-*-* $NIGHT_TIME
[Install]
WantedBy=timers.target
UNITFILE
    sudo systemctl daemon-reload
    sudo systemctl enable intelliroads-auto-update.service
    sudo systemctl enable --now intelliroads-auto-update-night.timer
    echo "On. The site updates each time the server starts, and at $NIGHT_TIME if no dashboard is open."
    ;;
off)
    sudo systemctl disable intelliroads-auto-update.service
    sudo systemctl disable --now intelliroads-auto-update-night.timer 2> /dev/null || true   # not there before the first "on"
    echo "Off. Use ./update.sh to update."
    ;;
status)
    systemctl is-enabled -q intelliroads-auto-update.service 2> /dev/null && echo "On." || echo "Off."
    [ ! -f "$STATE" ] || cut -d' ' -f2- "$STATE"
    ;;
*) echo "Use: ./auto-update.sh on, off or status"; exit 1 ;;
esac
