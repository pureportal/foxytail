#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${GITHUB_WORKSPACE:?}" "${GITHUB_ENV:?}" "${GITHUB_RUN_ID:?}" "${GITHUB_RUN_ATTEMPT:?}" "${MEDIA_FFMPEG:?}"
image=lscr.io/linuxserver/sabnzbd@sha256:382f9bd4e3f6df2abf7bcc92edada0c5bd4d4ff26eb5416f257ac54989464fa1
schema="e2e_$(openssl rand -hex 8)"
fixture_root="$GITHUB_WORKSPACE/data/$schema"
test_uid="$(id -u)"
test_gid="$(id -g)"
test "$test_uid" -ne 0
FOXYTAIL_CI_SAB_DOWNLOAD="foxytail-ci-sab-download-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
FOXYTAIL_CI_NNTP="foxytail-ci-nntp-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
FOXYTAIL_CI_NNTP_NETWORK="foxytail-ci-nntp-network-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
printf 'FOXYTAIL_CI_SAB_DOWNLOAD=%s\nFOXYTAIL_CI_NNTP=%s\nFOXYTAIL_CI_NNTP_NETWORK=%s\n' "$FOXYTAIL_CI_SAB_DOWNLOAD" "$FOXYTAIL_CI_NNTP" "$FOXYTAIL_CI_NNTP_NETWORK" >> "$GITHUB_ENV"
mkdir -p "$fixture_root/incoming" "$fixture_root/nntp-incomplete" "$fixture_root/nntp-ready"
"$MEDIA_FFMPEG" -hide_banner -loglevel error -y -f lavfi -i sine=frequency=523:duration=3 -c:a flac -metadata 'title=Downloaded fixture' "$fixture_root/source.flac"
NNTP_TEST_SHA256="$(sha256sum "$fixture_root/source.flac" | cut -d ' ' -f 1)"
export NNTP_TEST_PASSWORD="$(openssl rand -hex 32)"
printf '::add-mask::%s\n' "$NNTP_TEST_PASSWORD"
docker network create --internal "$FOXYTAIL_CI_NNTP_NETWORK"
docker run --detach --name "$FOXYTAIL_CI_NNTP" --memory 64m --cpus 1 --user "$test_uid:$test_gid" --read-only --cap-drop ALL --security-opt no-new-privileges:true --network "$FOXYTAIL_CI_NNTP_NETWORK" --network-alias foxytail-fixture-nntp --env NNTP_TEST_PASSWORD --env PYTHONDONTWRITEBYTECODE=1 --mount "type=bind,src=$GITHUB_WORKSPACE/tests/fixtures/nntp.py,dst=/fixture/nntp.py,readonly" --mount "type=bind,src=$fixture_root/source.flac,dst=/fixture/track.flac,readonly" --mount "type=bind,src=$fixture_root/nntp-ready,dst=/ready,readonly" --entrypoint python3 "$image" /fixture/nntp.py /fixture/track.flac /ready
docker run --detach --name "$FOXYTAIL_CI_SAB_DOWNLOAD" --memory 512m --cpus 2 --publish 127.0.0.1:18087:8080 --env PUID="$test_uid" --env PGID="$test_gid" --env TZ=Etc/UTC --mount "type=bind,src=$fixture_root/incoming,dst=/downloads" --mount "type=bind,src=$fixture_root/nntp-incomplete,dst=/incomplete-downloads" "$image"
docker network connect "$FOXYTAIL_CI_NNTP_NETWORK" "$FOXYTAIL_CI_SAB_DOWNLOAD"
ready=false
for attempt in {1..60}; do
    if curl --fail --silent 'http://127.0.0.1:18087/api?mode=version&output=json' | python3 -c 'import json,sys; assert json.load(sys.stdin)["version"] == "5.1.3"' 2>/dev/null; then ready=true; break; fi
    sleep 2
done
test "$ready" = true
export SAB_DOWNLOAD_TEST_API_KEY="$(docker exec "$FOXYTAIL_CI_SAB_DOWNLOAD" python3 -c 'import pathlib,re; content=pathlib.Path("/config/sabnzbd.ini").read_text(); key=re.search(r"^api_key\s*=\s*([a-f0-9]{32,64})\s*$",content,re.MULTILINE); assert key; print(key.group(1),end="")')"
export SAB_DOWNLOAD_TEST_URL=http://127.0.0.1:18087
printf '::add-mask::%s\n' "$SAB_DOWNLOAD_TEST_API_KEY"
python3 "$GITHUB_WORKSPACE/tests/fixtures/configure-sab.py"
printf 'MEDIA_DB_SCHEMA=%s\nSAB_DOWNLOAD_TEST_URL=%s\nSAB_DOWNLOAD_TEST_API_KEY=%s\nE2E_SAB_INCOMING=%s\nE2E_SAB_READY=%s\nNNTP_TEST_SHA256=%s\n' "$schema" "$SAB_DOWNLOAD_TEST_URL" "$SAB_DOWNLOAD_TEST_API_KEY" "$fixture_root/incoming" "$fixture_root/nntp-ready" "$NNTP_TEST_SHA256" >> "$GITHUB_ENV"
unset NNTP_TEST_PASSWORD SAB_DOWNLOAD_TEST_API_KEY
