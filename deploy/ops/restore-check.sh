#!/bin/sh
set -eu
[ "$PGHOST" = 'restore-db' ] && [ "$PGDATABASE" = 'restore_check' ] || { echo 'Refusing non-isolated restore target' >&2; exit 1; }
name="${PARKING_RESTORE_FILE:-}"
printf '%s' "$name" | grep -Eq '^parking-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{16}\.dump$' || { echo 'Select a generated backup basename with PARKING_RESTORE_FILE' >&2; exit 1; }
[ -f "/backups/$name" ] && [ -f "/backups/$name.sha256" ] || exit 1
sha256sum -c "/backups/$name.sha256"
export PGPASSWORD="$(cat /run/secrets/db_admin_password)"
tables="$(psql -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'")"
[ "$tables" = '0' ] || { echo 'Restore database is not empty; refusing to overwrite it' >&2; exit 1; }
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname="$PGDATABASE" "/backups/$name"
psql -v ON_ERROR_STOP=1 -c "SELECT count(*) AS migrations FROM flyway_schema_history WHERE success; SELECT count(*) AS users FROM app_user; SELECT count(*) AS stays FROM stay; SELECT count(*) AS payments FROM payment; SELECT count(*) AS shifts FROM cash_shift; SELECT count(*) AS audit_events FROM audit_event;"
printf '%s\n' 'Isolated restore completed. The primary database was not modified.'
