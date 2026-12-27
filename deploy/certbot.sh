#!/bin/sh
# Gets the HTTPS certificate once, then renews it. No email address is stored.
set -u
while [ ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; do
    sleep 15
    certbot certonly --webroot -w /var/www/certbot -d "$DOMAIN" -d "www.$DOMAIN" \
        --cert-name "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email && break
    echo "No certificate yet. Trying again in 20 minutes."
    sleep 1200
done
while true; do
    sleep 12h
    certbot renew --webroot -w /var/www/certbot --quiet
done
