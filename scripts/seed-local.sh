#!/bin/sh
set -eu
[ "${PARKING_SEED_LOCAL_ONLY:-}" = '1' ] && [ "$PGHOST" = 'db' ] && [ "$PGUSER" = 'parking' ] && [ "$PGDATABASE" = 'parking' ] || {
    echo 'This seeder only supports the local compose.yaml database.' >&2
    exit 1
}
exec psql -v ON_ERROR_STOP=1 -v seed_guard="$PARKING_SEED_LOCAL_ONLY" -f /scripts/seed-local.sql
