#!/bin/sh
# Starts Nginx in bootstrap mode until a certificate exists, then in application mode.
# Every CERT_CHECK_INTERVAL seconds it compares the certificate checksum and, when the certificate
# is first issued or renewed, re-renders the configuration and reloads Nginx gracefully.
# Certbot only writes files to the shared volume; it needs no access to the Docker socket.
set -eu
: "${PUBLIC_HOST:?PUBLIC_HOST is required}"
LIVE=/etc/letsencrypt/live/eventbook
ACTIVE=/etc/nginx/conf.d/eventbook.conf

mode() {
    if [ -s "$LIVE/fullchain.pem" ] && [ -s "$LIVE/privkey.pem" ]; then echo app; else echo bootstrap; fi
}
fingerprint() {
    if [ -s "$LIVE/fullchain.pem" ]; then cksum < "$LIVE/fullchain.pem"; else echo none; fi
}
render() {
    envsubst '${PUBLIC_HOST}' < "/etc/nginx/eventbook/$1.conf.template" > "$ACTIVE"
}

current_mode=$(mode)
render "$current_mode"
current_print=$(fingerprint)
nginx -t -q
echo "eventbook-nginx: starting in $current_mode mode"
nginx -g 'daemon off;' &
nginx_pid=$!
trap 'kill -TERM "$nginx_pid" 2>/dev/null; wait "$nginx_pid"; exit 0' TERM INT QUIT

while kill -0 "$nginx_pid" 2>/dev/null; do
    sleep "${CERT_CHECK_INTERVAL:-60}" &
    wait $! || true
    next_print=$(fingerprint)
    [ "$next_print" = "$current_print" ] && continue
    next_mode=$(mode)
    cp "$ACTIVE" "$ACTIVE.previous"
    render "$next_mode"
    if nginx -t -q; then
        nginx -s reload
        echo "eventbook-nginx: certificate changed, reloaded in $next_mode mode"
        current_print=$next_print
        current_mode=$next_mode
    else
        echo "eventbook-nginx: configuration test failed, keeping $current_mode mode" >&2
        mv "$ACTIVE.previous" "$ACTIVE"
    fi
done
wait "$nginx_pid"
