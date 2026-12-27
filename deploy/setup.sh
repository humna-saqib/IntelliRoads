#!/bin/bash
# One time set up of a new Ubuntu 24.04 server. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")"

sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2 docker-buildx git
sudo systemctl enable --now docker

# Extra memory on disk, so the build does not run out on a 4 GB server.
if [ ! -f /swapfile ]; then
    sudo fallocate -l 2G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
    sudo swapon /swapfile
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab > /dev/null
fi

if [ ! -f .env ]; then
    umask 077
    {
        echo "DOMAIN=${DOMAIN:-intelliroads.tech}"
        echo "ADMIN_USERNAME=admin"
        echo "ADMIN_PASSWORD=$(openssl rand -base64 18 | tr -d '/+=')"
        echo "SECRET_KEY=$(openssl rand -hex 32)"
    } > .env
    echo "Made deploy/.env with a new random password."
fi
echo "Set up is done. Next: ./update.sh"
