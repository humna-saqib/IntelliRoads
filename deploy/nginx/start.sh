#!/bin/sh
# Serves HTTP until the certificate exists, then switches to HTTPS by itself.
set -eu
CERT=/etc/letsencrypt/live/$DOMAIN/fullchain.pem
CONF=/etc/nginx/conf.d/default.conf

write_config() {
    {
        echo 'limit_req_zone $binary_remote_addr zone=login:10m rate=10r/m;'
        # Browser caching. Built files carry a hash in their name, so they never change.
        echo 'map "$status:$uri" $cache_control {'
        echo '    default "";'
        echo '    "~^(200|206|304):/assets/" "public, max-age=31536000, immutable";'
        echo '    "~^(200|304):/index\.html$" "no-cache";'
        echo '    "~^(200|304):/[^/]+\.(svg|png)$" "public, max-age=3600, stale-while-revalidate=86400";'
        echo '    "~^[0-9]+:/(api/|health$)" "no-store";'
        echo '}'
        echo 'server {'
        echo '    listen 80;'
        echo "    server_name $DOMAIN www.$DOMAIN;"
        echo '    location /.well-known/acme-challenge/ { root /var/www/certbot; }'
        if [ -f "$CERT" ]; then
            echo "    location / { return 301 https://$DOMAIN\$request_uri; }"
        else
            echo '    location / { default_type text/plain; return 503 "HTTPS is being set up. Try again in a minute."; }'
        fi
        echo '}'
        if [ -f "$CERT" ]; then
            echo 'server {'
            echo '    listen 443 ssl;'
            echo '    http2 on;'
            echo "    server_name $DOMAIN www.$DOMAIN;"
            echo "    ssl_certificate $CERT;"
            echo "    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;"
            echo '    ssl_protocols TLSv1.2 TLSv1.3;'
            echo '    include /etc/intelliroads/common.conf;'
            echo '}'
        fi
    } > "$CONF"
}

write_config
(
    if [ ! -f "$CERT" ]; then
        while [ ! -f "$CERT" ]; do sleep 10; done
        write_config
        nginx -s reload
    fi
    # Pick up renewed certificates.
    while true; do sleep 12h; nginx -s reload; done
) &
exec nginx -g 'daemon off;'
