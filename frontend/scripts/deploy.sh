#!/usr/bin/env bash
# Deploy the current branch: pull, build, back up, migrate, restart, check.
#   scripts/deploy.sh             latest commit of the checked-out branch
#   scripts/deploy.sh --no-pull   exactly what is checked out (first deploy, or a rollback)
. "$(dirname "$0")/lib.sh"

main() {
    if [ "${1:-}" != "--no-pull" ]; then say "Pulling"; git pull --ff-only; fi

    say "Building images"
    compose build

    say "Starting the database"
    compose up -d --wait db
    if [ "$(compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "select to_regclass('"'django_migrations'"') is not null"')" = t ]; then
        scripts/backup.sh
    fi

    say "Migrating and collecting static files"
    compose run --rm backend sh -c "python manage.py migrate --noinput && python manage.py collectstatic --noinput"

    say "Starting everything"
    compose up -d --wait --remove-orphans

    say "Checking through Nginx"
    scripts/smoke-test.sh
    docker image prune -f >/dev/null
    say "Deployed $(git rev-parse --short HEAD 2>/dev/null || echo 'this version')"
}
# Bash has read the whole function before it runs, so a pull that changes this file is harmless.
main "$@"; exit
