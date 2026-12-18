#!/bin/sh
set -eu
interval="${PARKING_BACKUP_INTERVAL_SECONDS:-86400}"
retention="${PARKING_BACKUP_RETENTION_DAYS:-14}"
case "$interval:$retention" in *[!0-9:]*|:*|*:) echo 'Invalid backup interval/retention' >&2; exit 1;; esac
[ "$interval" -ge 60 ] && [ "$interval" -le 2592000 ] && [ "$retention" -ge 1 ] && [ "$retention" -le 365 ] || exit 1
export PGPASSWORD="$(cat /run/secrets/db_password)"
# Avoid creating an empty initial archive while Flyway and the first administrator are being initialized.
# Existing databases can still be backed up if the API itself is unavailable.
until psql -At -v ON_ERROR_STOP=1 -c "SELECT EXISTS (SELECT 1 FROM app_user WHERE role = 'ADMIN')" 2>/dev/null | grep -qx t; do
    sleep 5 & wait $!
done
while :; do
    if sh /ops/backup.sh; then
        find /backups -maxdepth 1 -type f \( -name 'parking-*.dump' -o -name 'parking-*.dump.sha256' \) -mmin "+$((retention * 1440))" -delete
        sleep "$interval" & wait $!
    else
        echo 'Backup failed; retrying in 60 seconds' >&2
        sleep 60 & wait $!
    fi
done
