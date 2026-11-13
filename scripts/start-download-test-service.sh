#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${GITHUB_WORKSPACE:?}" "${GITHUB_ENV:?}" "${MEDIA_FFMPEG:?}"
schema="e2e_$(openssl rand -hex 8)"
fixture_root="$GITHUB_WORKSPACE/data/$schema"
mkdir -p "$fixture_root/nntp-ready"
"$MEDIA_FFMPEG" -hide_banner -loglevel error -y -f lavfi -i sine=frequency=523:duration=3 -c:a flac -metadata 'title=Downloaded fixture' "$fixture_root/source.flac"
NNTP_TEST_SHA256="$(sha256sum "$fixture_root/source.flac" | cut -d ' ' -f 1)"
export NNTP_TEST_PASSWORD="$(openssl rand -hex 32)"
printf '::add-mask::%s\n' "$NNTP_TEST_PASSWORD"
PYTHONDONTWRITEBYTECODE=1 nohup python3 "$GITHUB_WORKSPACE/tests/fixtures/nntp.py" "$fixture_root/source.flac" "$fixture_root/nntp-ready" > "$fixture_root/nntp.log" 2>&1 &
nntp_pid=$!
ready=false
for attempt in {1..30}; do
    if (exec 3<>/dev/tcp/127.0.0.1/8119) 2>/dev/null; then ready=true; break; fi
    sleep 1
done
test "$ready" = true
printf 'MEDIA_DB_SCHEMA=%s\nFOXYTAIL_CI_NNTP_PID=%s\nNNTP_TEST_HOST=127.0.0.1\nNNTP_TEST_PORT=8119\nNNTP_TEST_PASSWORD=%s\nE2E_NNTP_READY=%s\nNNTP_TEST_SHA256=%s\n' "$schema" "$nntp_pid" "$NNTP_TEST_PASSWORD" "$fixture_root/nntp-ready" "$NNTP_TEST_SHA256" >> "$GITHUB_ENV"
