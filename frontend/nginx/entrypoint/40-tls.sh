#!/bin/sh
# Runs before Nginx starts. Uses the Let's Encrypt certificate if there is one, otherwise a temporary self-signed
# one, so that Nginx can start and answer the certificate challenge. Then re-checks every 6 hours: that is how a
# renewed certificate comes into use without a restart.
set -eu
: "${DOMAIN:?Set DOMAIN in .env}"
LIVE="/etc/letsencrypt/live/$DOMAIN"
TLS=/etc/nginx/tls
mkdir -p "$TLS"

if [ -f "$LIVE/fullchain.pem" ] && [ -f "$LIVE/privkey.pem" ]; then
    ln -sf "$LIVE/fullchain.pem" "$TLS/fullchain.pem"
    ln -sf "$LIVE/privkey.pem" "$TLS/privkey.pem"
    echo "tls: using the Let's Encrypt certificate for $DOMAIN"
else
    rm -f "$TLS/fullchain.pem" "$TLS/privkey.pem"
    openssl req -x509 -nodes -newkey rsa:2048 -days 30 -subj "/CN=$DOMAIN" -addext "subjectAltName=DNS:$DOMAIN" \
        -keyout "$TLS/privkey.pem" -out "$TLS/fullchain.pem" 2>/dev/null
    echo "tls: no certificate for $DOMAIN yet, using a temporary self-signed one (run scripts/init-tls.sh)"
fi

(while sleep 21600; do nginx -s reload || true; done) &
