#!/usr/bin/env bash
# Replace the whole database with a backup:  scripts/restore.sh backups/spendwise-....dump
. "$(dirname "$0")/lib.sh"
file=${1:-}; [ -f "$file" ] || die "usage: scripts/restore.sh backups/<file>.dump"
compose exec -T db pg_restore --list < "$file" > /dev/null || die "$file is not a readable backup"

read -r -p "This REPLACES all current data with $file. Type 'restore' to continue: " answer
[ "$answer" = restore ] || die "cancelled, nothing was changed"

say "Saving the current data first"
scripts/backup.sh
say "Restoring"
compose stop backend
compose exec -T db sh -c 'dropdb --force -U "$POSTGRES_USER" --maintenance-db=postgres "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" --maintenance-db=postgres "$POSTGRES_DB"'
compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error --single-transaction' < "$file"
compose run --rm backend python manage.py migrate --noinput        # an older backup may predate the current schema
compose up -d --wait
say "Restored $file"
