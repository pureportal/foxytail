#!/bin/sh
set -eu
umask 077
mkdir -p secrets data/media data/cache data/artwork data/incoming
chmod 700 secrets
for name in postgres_password app_db_password migrator_db_password redis_password master_key; do
  if [ ! -e "secrets/$name" ]; then openssl rand -hex 32 > "secrets/$name"; fi
done
chmod 444 secrets/postgres_password secrets/app_db_password secrets/migrator_db_password secrets/redis_password secrets/master_key
printf '%s\n' 'Set MEDIA_PUBLIC_BASE_URL to your HTTPS origin, then run docker compose up --build -d.'
