#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${MEDIA_BACKUP_IDENTITY:?Set an age identity file}"
database="${1:?Choose the encrypted database dump}"
identity="${2:?Choose the encrypted identity archive}"
checksums="${3:?Choose the checksum manifest}"
test -f "$database"
test -f "$identity"
test -f "$checksums"
database="$(realpath "$database")"
identity="$(realpath "$identity")"
checksums="$(realpath "$checksums")"
snapshot="$(dirname "$checksums")"
[[ "$database" == "$snapshot/database.dump.age" && "$identity" == "$snapshot/identity.tar.age" ]]
awk '
    $1 ~ /^[a-f0-9]+$/ && length($1) == 64 && ($2 == "database.dump.age" || $2 == "identity.tar.age") { seen[$2]++; count++; next }
    { invalid = 1 }
    END { if (invalid || count != 2 || seen["database.dump.age"] != 1 || seen["identity.tar.age"] != 1) exit 1 }
' "$checksums"
(cd "$snapshot"; sha256sum --check --strict "$checksums")
script_directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
age --decrypt --identity "$MEDIA_BACKUP_IDENTITY" "$identity" | python3 "$script_directory/check-backup-identity.py"
restore_database="foxytail_restore_$(openssl rand -hex 8)"
restore_role="foxytail_restore_$(openssl rand -hex 8)"
[[ "$restore_database" =~ ^foxytail_restore_[a-f0-9]{16}$ && "$restore_role" =~ ^foxytail_restore_[a-f0-9]{16}$ ]]
export FOXYTAIL_RESTORE_PASSWORD="$(openssl rand -hex 32)"
export PGPASSWORD="$FOXYTAIL_RESTORE_PASSWORD"
created_database=false
created_role=false
cleanup() {
    if "$created_database"; then docker compose exec -T db dropdb -U postgres --force "$restore_database"; fi
    if "$created_role"; then
        docker compose exec -T db psql -U postgres -d foxytail --set=ON_ERROR_STOP=1 --set=restore_role="$restore_role" <<'SQL'
DROP ROLE :"restore_role";
SQL
    fi
    unset FOXYTAIL_RESTORE_PASSWORD PGPASSWORD
}
trap cleanup EXIT
docker compose exec -T -e FOXYTAIL_RESTORE_PASSWORD db psql -U postgres -d foxytail --set=ON_ERROR_STOP=1 --set=restore_role="$restore_role" <<'SQL'
\getenv restore_password FOXYTAIL_RESTORE_PASSWORD
CREATE ROLE :"restore_role" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'restore_password';
SQL
created_role=true
docker compose exec -T db createdb -U postgres --template=template0 --owner="$restore_role" "$restore_database"
created_database=true
age --decrypt --identity "$MEDIA_BACKUP_IDENTITY" "$database" | docker compose exec -T -e PGPASSWORD db pg_restore -h 127.0.0.1 -U "$restore_role" --no-owner --no-acl --exit-on-error --dbname="$restore_database"
docker compose exec -T -e PGPASSWORD db psql -h 127.0.0.1 -U "$restore_role" -d "$restore_database" --set=ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
    IF (SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls FROM pg_roles WHERE rolname=current_user) THEN RAISE EXCEPTION 'Restore role is privileged'; END IF;
    IF (SELECT count(*) FROM foxytail.installation) != 1 THEN RAISE EXCEPTION 'Installation identity is missing'; END IF;
    IF (SELECT count(*) FROM foxytail._sqlx_migrations) = 0 OR EXISTS(SELECT 1 FROM foxytail._sqlx_migrations WHERE NOT success) THEN RAISE EXCEPTION 'Migrations are incomplete'; END IF;
END $$;
SQL
printf '%s\n' 'Backup decryption and isolated database restoration passed.'
