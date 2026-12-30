# shellcheck shell=bash
# Shared by the scripts next to it. Sourced, not run.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

compose() { docker compose -f docker-compose.prod.yml "$@"; }
say() { printf '\n==> %s\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }
# Read one value from .env without running the file as code.
env_value() { sed -n "s/^$1=//p" .env | tail -n 1; }

[ -f .env ] || die ".env is missing. Copy .env.production.example to .env and fill it in."
