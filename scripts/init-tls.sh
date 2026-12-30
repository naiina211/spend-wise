#!/usr/bin/env bash
# Get the first Let's Encrypt certificate. Run once, after DNS points here and scripts/deploy.sh has succeeded.
#   scripts/init-tls.sh you@example.com --staging   a practice run (not trusted by browsers, no rate limit)
#   scripts/init-tls.sh you@example.com             the real one
# By running this you accept the Let's Encrypt subscriber agreement: https://letsencrypt.org/repository/
. "$(dirname "$0")/lib.sh"
EMAIL=${1:-}; [ -n "$EMAIL" ] || die "usage: scripts/init-tls.sh you@example.com [--staging]"
DOMAIN=$(env_value DOMAIN)
extra=()
case "${2:-}" in
    --staging) extra=(--staging) ;;
    "") ;;
    *) die "unknown option: $2" ;;
esac
# --force-renewal lets the real certificate replace one from a practice run.
compose run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/certbot -d "$DOMAIN" --cert-name "$DOMAIN" \
    --email "$EMAIL" --agree-tos --no-eff-email --non-interactive --force-renewal "${extra[@]}"
compose restart nginx
say "Done. Open https://$DOMAIN"
