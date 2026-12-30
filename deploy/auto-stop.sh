#!/bin/bash
# Turns the server off when nobody has the dashboard open, to save cloud credit.
#   ./auto-stop.sh on [minutes]   start (60 minutes if not given)
#   ./auto-stop.sh off            stop doing this
#   ./auto-stop.sh status         show the setting and the time left
# In use means: a signed in dashboard is open, someone is on the server by SSH, or an update is running.
set -euo pipefail

SEEN=${SEEN:-/run/intelliroads-last-seen}   # in /run, so each start gets the full time
UNIT=/etc/systemd/system/intelliroads-auto-stop
PROC=${PROC:-/proc}

dashboards() {
    # The dashboard keeps one connection open. Sign in is checked before it stays open.
    local pid
    pid=$(docker ps -q --filter label=com.docker.compose.project=intelliroads --filter label=com.docker.compose.service=app |
        head -1 | xargs -r docker inspect -f '{{.State.Pid}}' 2>/dev/null) || true
    [ -n "$pid" ] || { echo 0; return; }
    # 1F40 is port 8000, 01 is an open connection.
    cat "$PROC/$pid/net/tcp" "$PROC/$pid/net/tcp6" 2>/dev/null | awk '$2 ~ /:1F40$/ && $4 == "01"' | wc -l
}

in_use() {
    [ "$(dashboards)" -gt 0 ] || [ -n "$(who)" ] || pgrep -fx '(/bin/)?bash ([^ ]*/)?update\.sh' > /dev/null
}

idle_minutes() { echo $((($(date +%s) - $(stat -c %Y "$SEEN")) / 60)); }

case "${1:-status}" in
check)  # run by the timer every minute
    limit=${2:?}
    if [ ! -f "$SEEN" ] || in_use; then
        touch "$SEEN"
    elif [ "$(idle_minutes)" -ge "$limit" ]; then
        echo "Nobody used the site for $limit minutes. Turning the server off."
        ${POWEROFF:-systemctl poweroff}
    fi
    ;;
dashboards) dashboards || true ;;  # asked by auto-update.sh. No IPv6 file is not an error
on)
    minutes=${2:-60}
    [[ $minutes =~ ^[0-9]+$ ]] && [ "$minutes" -ge 15 ] || { echo "Use a whole number, 15 or more."; exit 1; }
    sudo install -m 755 "$0" /usr/local/bin/intelliroads-auto-stop
    sudo tee "$UNIT.service" > /dev/null <<UNITFILE
[Unit]
Description=Turn the server off when IntelliRoads is not used
[Service]
Type=oneshot
ExecStart=/usr/local/bin/intelliroads-auto-stop check $minutes
UNITFILE
    sudo tee "$UNIT.timer" > /dev/null <<UNITFILE
[Unit]
Description=Check every minute if IntelliRoads is used
[Timer]
OnBootSec=2min
OnUnitActiveSec=1min
[Install]
WantedBy=timers.target
UNITFILE
    sudo touch "$SEEN"
    sudo systemctl daemon-reload
    sudo systemctl enable intelliroads-auto-stop.timer
    sudo systemctl restart intelliroads-auto-stop.timer
    echo "On. The server turns off after $minutes minutes with nobody using it."
    ;;
off)
    sudo systemctl disable --now intelliroads-auto-stop.timer
    echo "Off. The server stays on until you stop it."
    ;;
status)
    if systemctl is-active -q intelliroads-auto-stop.timer; then
        limit=$(awk '/^ExecStart/ {print $NF}' "$UNIT.service")
        echo "On. Turns off after $limit minutes with nobody using it. Not used for $(idle_minutes) minutes."
    else
        echo "Off."
    fi
    ;;
*) echo "Use: ./auto-stop.sh on [minutes], off or status"; exit 1 ;;
esac
