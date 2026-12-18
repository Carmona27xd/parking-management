#!/bin/sh
# Disposable integration environment only; never targets an existing production project.
set -eu
export PARKING_DOMAIN=localhost PARKING_ACME_EMAIL=deployment-test@example.invalid
export PARKING_BIND_ADDRESS=127.0.0.1 PARKING_HTTP_PORT=18090 PARKING_HTTPS_PORT=18443
export PARKING_DB_PASSWORD_FILE=./outputs/deploy-secrets/db_password
export PARKING_DB_ADMIN_PASSWORD_FILE=./outputs/deploy-secrets/db_admin_password
export PARKING_ADMIN_PASSWORD_FILE=./outputs/deploy-secrets/admin_password
mkdir -p outputs/deploy-secrets
for name in db_password db_admin_password admin_password; do
    if [ -f "outputs/deploy-secrets/$name" ]; then chmod 600 "outputs/deploy-secrets/$name"; fi
done
for name in db_password db_admin_password; do
    openssl rand -hex 32 > "outputs/deploy-secrets/$name.tmp"
    tr -d '\n' < "outputs/deploy-secrets/$name.tmp" > "outputs/deploy-secrets/$name"
    rm "outputs/deploy-secrets/$name.tmp"
done
printf '%s' 'Deployment-test-admin-123!' > outputs/deploy-secrets/admin_password
chmod 700 outputs/deploy-secrets
chmod 444 outputs/deploy-secrets/db_password outputs/deploy-secrets/db_admin_password outputs/deploy-secrets/admin_password
compose() { docker compose -p parking-deployment-test -f compose.production.yaml "$@"; }
cleanup() {
    result=$?
    if [ "$result" -ne 0 ]; then compose --profile ops logs --no-color --tail 80; fi
    compose --profile ops --profile test down -v --remove-orphans
    exit "$result"
}
trap cleanup EXIT
compose --profile ops --profile test config --format json > outputs/production-config.json
node scripts/check-production-config.mjs outputs/production-config.json
compose up --build -d
compose run --rm deployment-check
privileges="$(compose exec -T db psql -U postgres -d parking -At -c "SELECT rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname = 'parking'")"
[ "$privileges" = 'f' ]
backup="$(compose run --rm --no-deps --entrypoint sh backup /ops/backup.sh)"
export PARKING_RESTORE_FILE="$backup"
compose --profile ops up -d --force-recreate --renew-anon-volumes restore-db
compose run --rm restore-check
stats="SELECT json_build_array((SELECT count(*) FROM stay),(SELECT count(*) FROM payment),(SELECT count(*) FROM app_user),(SELECT count(*) FROM cash_shift),(SELECT count(*) FROM audit_event),(SELECT count(*) FROM flyway_schema_history));"
source="$(compose exec -T db psql -U postgres -d parking -At -c "$stats")"
restored="$(compose exec -T restore-db psql -U postgres -d restore_check -At -c "$stats")"
[ "$source" = "$restored" ]
if compose run --rm restore-check; then
    echo 'Restore incorrectly overwrote a populated validation database' >&2
    exit 1
fi
compose stop db
compose run --rm --no-deps deployment-check node /scripts/deployment-health-smoke.mjs
printf '%s\n' 'Production setup verified: HTTPS application flow and isolated backup restore with matching record counts.'
