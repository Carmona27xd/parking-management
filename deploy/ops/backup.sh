#!/bin/sh
set -eu
umask 077
export PGPASSWORD="$(cat /run/secrets/db_password)"
id="$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')"
name="parking-$(date -u +%Y%m%dT%H%M%SZ)-$id.dump"
partial="/backups/$name.partial"
trap 'rm -f "$partial"' EXIT HUP INT TERM
pg_dump --format=custom --no-owner --no-acl --file="$partial"
pg_restore --list "$partial" >/dev/null
mv "$partial" "/backups/$name"
sha256sum "/backups/$name" > "/backups/$name.sha256"
printf '%s\n' "$name"
