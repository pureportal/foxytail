#!/bin/sh
set -eu
export FOXYTAIL_APP_PASSWORD="$(cat /run/secrets/app_db_password)"
export FOXYTAIL_MIGRATOR_PASSWORD="$(cat /run/secrets/migrator_db_password)"
psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v ON_ERROR_STOP=1 <<'SQL'
\getenv app_password FOXYTAIL_APP_PASSWORD
\getenv migrator_password FOXYTAIL_MIGRATOR_PASSWORD
CREATE ROLE foxytail_app LOGIN PASSWORD :'app_password';
CREATE ROLE foxytail_migrator LOGIN PASSWORD :'migrator_password';
CREATE SCHEMA foxytail AUTHORIZATION foxytail_migrator;
CREATE EXTENSION pg_trgm WITH SCHEMA public;
GRANT USAGE ON SCHEMA foxytail TO foxytail_app;
ALTER DEFAULT PRIVILEGES FOR ROLE foxytail_migrator IN SCHEMA foxytail GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO foxytail_app;
ALTER DEFAULT PRIVILEGES FOR ROLE foxytail_migrator IN SCHEMA foxytail GRANT USAGE,SELECT ON SEQUENCES TO foxytail_app;
SQL
unset FOXYTAIL_APP_PASSWORD FOXYTAIL_MIGRATOR_PASSWORD
