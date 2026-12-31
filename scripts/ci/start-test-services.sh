#!/usr/bin/env bash
set -euo pipefail
DB_PASSWORD=$(openssl rand -hex 32)
REDIS_PASSWORD=$(openssl rand -hex 32)
MEDIA_MASTER_KEY=$(openssl rand -hex 32)
for setting in DB_PASSWORD REDIS_PASSWORD MEDIA_MASTER_KEY; do
  printf '::add-mask::%s\n' "${!setting}"
  printf '%s=%s\n' "$setting" "${!setting}" >> "$GITHUB_ENV"
done
FOXYTAIL_CI_POSTGRES="foxytail-ci-postgres-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
FOXYTAIL_CI_REDIS="foxytail-ci-redis-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
printf 'FOXYTAIL_CI_POSTGRES=%s\nFOXYTAIL_CI_REDIS=%s\n' "$FOXYTAIL_CI_POSTGRES" "$FOXYTAIL_CI_REDIS" >> "$GITHUB_ENV"
export POSTGRES_PASSWORD="$DB_PASSWORD" REDIS_PASSWORD
docker run --detach --name "$FOXYTAIL_CI_POSTGRES" --publish 127.0.0.1:5432:5432 --env POSTGRES_DB=foxytail --env POSTGRES_USER=postgres --env POSTGRES_PASSWORD --health-cmd 'pg_isready -h 127.0.0.1 -U postgres' --health-interval 2s --health-timeout 5s --health-retries 30 postgres:18.7
docker run --detach --name "$FOXYTAIL_CI_REDIS" --publish 127.0.0.1:6379:6379 --env REDIS_PASSWORD --health-cmd 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli ping' --health-interval 2s --health-timeout 5s --health-retries 30 --entrypoint sh redis:8.12.2 -c 'exec redis-server --requirepass "$REDIS_PASSWORD"'
for service in "$FOXYTAIL_CI_POSTGRES" "$FOXYTAIL_CI_REDIS"; do
  for attempt in {1..60}; do
    state=$(docker inspect --format '{{.State.Health.Status}}' "$service")
    if [ "$state" = healthy ]; then break; fi
    if [ "$state" = unhealthy ]; then docker logs "$service"; exit 1; fi
    sleep 2
  done
  test "$state" = healthy
done
