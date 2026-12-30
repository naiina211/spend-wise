#!/usr/bin/env bash
# Save the database to backups/, keep 14 days, and copy it to S3 when BACKUP_S3_BUCKET is set.
. "$(dirname "$0")/lib.sh"
umask 077                                  # it is people's financial data: readable by this user only
mkdir -p backups
file="backups/spendwise-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$file.partial"' EXIT

compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' > "$file.partial"
# A dump that cannot be read back is not a backup.
compose exec -T db pg_restore --list < "$file.partial" > /dev/null || die "the backup is not readable"
mv "$file.partial" "$file"
echo "Backup saved: $file ($(du -h "$file" | cut -f1))"

bucket=$(env_value BACKUP_S3_BUCKET)
if [ -n "$bucket" ]; then aws s3 cp --only-show-errors --sse AES256 "$file" "s3://$bucket/$(basename "$file")"; echo "Copied to s3://$bucket"; fi

find backups -name 'spendwise-*.dump' -mtime +14 -delete
