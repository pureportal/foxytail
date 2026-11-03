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
status="$(curl -fsS "$base/api/v1/setup")"

sign_in() {
  curl -fsS -c cookies.txt -H "Origin: $base" -H "Content-Type: application/json" \
    -d "{\"username\":\"smoke-admin\",\"password\":\"$(cat password.txt)\"}" "$base$1" >/dev/null
  curl -fsS -b cookies.txt "$base/api/v1/auth/me" | grep -q '"username":"smoke-admin"'
}

case "$phase" in
  first-start)
    echo "$status" | grep -q '"required":true'
    openssl rand -hex 16 > password.txt
    sign_in /api/v1/setup
    ;;
  restart)
    echo "$status" | grep -q '"required":false'
    sign_in /api/v1/auth/login
    ;;
  *)
    echo "Unknown phase: $phase" >&2
    exit 1
    ;;
esac
echo "Compose smoke test passed: $phase"
