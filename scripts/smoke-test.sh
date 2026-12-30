#!/usr/bin/env bash
# Ask the running production stack a few questions through Nginx, as a browser would. Run on the server.
# -k: right after the first deploy the certificate is still the temporary one.
. "$(dirname "$0")/lib.sh"
DOMAIN=$(env_value DOMAIN)
HTTP_PORT=${HTTP_PORT:-80} HTTPS_PORT=${HTTPS_PORT:-443}
failed=0

ask() { curl -sk --max-time 20 --resolve "$DOMAIN:$HTTPS_PORT:127.0.0.1" --resolve "$DOMAIN:$HTTP_PORT:127.0.0.1" "$@" || true; }     # a dead connection gives empty text, which fails its check
check() { # description, expected text, actual text
    if grep -qiF -- "$2" <<<"$3"; then echo "  ok    $1"; else echo "  FAIL  $1 (wanted: $2)"; failed=1; fi
}
S="https://$DOMAIN:$HTTPS_PORT"
for _ in $(seq 30); do [ -n "$(ask "$S/")" ] && break; sleep 1; done      # give Nginx a moment after a restart

check "http redirects to https"          "location: https://$DOMAIN/" "$(ask -I "http://$DOMAIN:$HTTP_PORT/")"
check "the app loads"                    '<div id="root">'            "$(ask "$S/")"
check "a deep link loads the app"        '<div id="root">'            "$(ask "$S/analytics?range=3m")"
check "a missing asset is a 404"         "404"                        "$(ask -o /dev/null -w '%{http_code}' "$S/assets/missing.js")"
check "the API and database are up"      '"database":"up"'            "$(ask "$S/api/v1/health/")"
check "private data needs a sign-in"     "401"                        "$(ask -o /dev/null -w '%{http_code}' "$S/api/v1/transactions/")"
check "admin styles are served"          "200"                        "$(ask -o /dev/null -w '%{http_code}' "$S/static/admin/css/base.css")"
headers=$(ask -I "$S/")
for h in strict-transport-security content-security-policy x-content-type-options x-frame-options referrer-policy; do
    check "header $h" "$h:" "$headers"
done
[ "$failed" = 0 ] || die "the smoke test failed. See: docker compose -f docker-compose.prod.yml logs --tail 50"
