#!/usr/bin/env bash
set -euo pipefail

phase="$1"
base=http://127.0.0.1:43990

ready=false
for _ in $(seq 1 120); do
  if curl -fsS "$base/health/ready" >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 2
done
if [ "$ready" != true ]; then
  echo "Foxytail did not become ready." >&2
  exit 1
fi

docker compose ps --status running --services | grep -qx worker
curl -fsS "$base/" | grep -q "<script"
setup="$(curl -fsS "$base/auth/config" | grep -o '"setup":[^,}]*')"

case "$phase" in
  first-start)
    [ "$setup" = '"setup":"owner"' ]
    token="$(docker compose logs server | grep -o 'token=[A-Za-z0-9_-]*' | tail -n 1 | cut -d= -f2)"
    curl -fsS -c cookies.txt -H "Origin: $base" -H "Content-Type: application/json" \
      -d "{\"token\":\"$token\",\"email\":\"smoke-admin@example.test\",\"password\":\"$(openssl rand -hex 16)\"}" \
      "$base/auth/setup" >/dev/null
    curl -fsS -b cookies.txt -X PUT -H "Origin: $base" -H "Content-Type: application/json" \
      -d '{"registration":"closed"}' "$base/auth/settings" >/dev/null
    curl -fsS "$base/auth/config" | grep -q '"setup":null'
    ;;
  restart)
    [ "$setup" = '"setup":null' ]
    ;;
  *)
    echo "Unknown phase: $phase" >&2
    exit 1
    ;;
esac
echo "Compose smoke test passed: $phase"
