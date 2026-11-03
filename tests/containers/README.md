# Container workflow tests

Build the production image from the source being tested:

```sh
docker build -f deploy/Dockerfile.server -t foxytail-cache-check .
```

Supply the database, Redis, and master-key environment variables used for local development. Set `MEDIA_FFMPEG` to an independently licensed FFmpeg executable with `libx264`. Set `NATIVE_TEST_TLS_CA`, `NATIVE_TEST_TLS_CERT`, and `NATIVE_TEST_TLS_KEY` to a test CA and a certificate/key valid for `127.0.0.1`. Certificate verification remains enabled.

```sh
FOXYTAIL_TEST_SERVER_IMAGE=foxytail-cache-check pnpm test:containers:cache
FOXYTAIL_TEST_SERVER_IMAGE=foxytail-cache-check pnpm test:containers:artwork
FOXYTAIL_TEST_SERVER_IMAGE=foxytail-cache-check pnpm test:containers:pairing
FOXYTAIL_TEST_SERVER_IMAGE=foxytail-cache-check pnpm test:containers:discovery
FOXYTAIL_TEST_SERVER_IMAGE=foxytail-cache-check pnpm test:containers:worker-recovery
FOXYTAIL_TEST_SERVER_IMAGE=foxytail-cache-check node tests/containers/smart-playlists.mjs
```

The runner pins the supplied tag to its local image ID before creating containers. It creates an isolated database schema, separate media, streaming-cache and artwork volumes, and a TLS proxy. Checks cover real FLAC-to-AAC conversion and H.264 remuxing, shared output, per-session tickets and cancellation, GET/HEAD/Range bytes, same-size cached-file corruption with restored timestamps, regeneration, incompatible worker policies, active eviction protection, expired-output removal, original-file preservation, and private worker diagnostics. The encoder hash and embedded preparation pipeline must match the tested source. Evidence is written to `test-results/container-cache-*.json`. Owned containers, volumes, schema, proxy, and temporary files are removed even when a check fails.

The artwork check uses its own schema and volumes with the same production image. It scans real JPEG/PNG sidecars for items, movies, series, albums and artists, verifies their decoded JPEG dimensions and byte limits, rejects anonymous requests, checks private no-store delivery, compares storage accounting, and verifies original media bytes. Episode images and album covers remain distinct from series posters and artist portraits. The API's artwork volume is read-only; the worker's is writable. Evidence is written to `test-results/container-artwork-*.json`. Embedded artwork and installed native image-cache behavior require separate checks.

The pairing check verifies access expiry, refresh rotation, idempotent retry, replay revocation, device cancellation, stream revocation, enrollment policy, approver restrictions and secret-free history. It also claims a real single-use invitation, requires explicit approval, checks viewing-only scope and revokes the issued device through invitation cancellation. It checks that automatic migrations reach the latest source migration and writes `test-results/container-pairing.json`.

The discovery check runs on the Linux Docker host because its announcer needs host networking. It verifies the real API descriptor over HTTPS, rejects an untrusted CA, checks the announcer's non-root and read-only isolation without database credentials or media mounts, and sends SIGTERM while periodic verification is blocked by a database lock. It writes `test-results/container-discovery-*.json`; multicast reception and physical LAN discovery require separate client checks.

The worker recovery check coordinates real remuxing and audio conversion with PostgreSQL locks, replaces an encoding generation immediately before publication and verifies that the stale attempt cannot publish assets or fail its replacement. It also holds the jobs table and verifies that both dispatcher lanes release capacity while their control queries remain blocked. Original input hashes must remain unchanged. It writes `test-results/container-worker-recovery.json` and does not qualify hardware encoding or global VRAM accounting.

On Windows, set `FOXYTAIL_TEST_DOCKER_DISTRIBUTION` to use a WSL Docker daemon. `FOXYTAIL_TEST_DOCKER_CONFIG` selects that Docker client's configuration directory. `FOXYTAIL_TEST_DATABASE_HOST` and `FOXYTAIL_TEST_REDIS_HOST` override only the container-facing service addresses when they differ from the test runner's addresses; ports and credentials remain shared. The daemon must expose published loopback ports to the runner.

For an isolated daemon with Docker firewall management disabled, set `FOXYTAIL_TEST_BRIDGE_FORWARDING=true` to add forwarding between containers on the fixture's own bridge. This requires running as root on Linux, or root access in the selected WSL distribution. The runner verifies the network's ownership label, adds only its named bridge rule and removes that exact rule during cleanup.

To verify cache and migration regressions in a non-root Linux container, build `tests/containers/Dockerfile.playback-cache`. It includes the source-verified GPL test FFmpeg build, separate from the production LGPL image. Pass the development-service environment variables to its default command:

```sh
docker build -f tests/containers/Dockerfile.playback-cache -t foxytail-cache-tests .
docker run --rm --user 1000:1000 --read-only --cap-drop ALL \
  --security-opt no-new-privileges:true --tmpfs /tmp:rw,nosuid,nodev,exec,size=512m \
  --memory 2g --cpus 2 \
  --env DB_HOST --env DB_PORT --env DB_NAME --env DB_USERNAME --env DB_PASSWORD \
  --env REDIS_HOST --env REDIS_PORT --env REDIS_PASSWORD --env MEDIA_MASTER_KEY \
  --env MEDIA_PUBLIC_BASE_URL --env MEDIA_ALLOW_LOCAL_HTTP foxytail-cache-tests
```

The test image also exercises all supported library extensions and SRT/WebVTT with real inputs, rejects disguised concat playlists, rejects unsupported cached probes, and verifies source repair without losing catalog identity. Metadata regressions cover queued work, cancellation during pending reads, session/administrator/protected-library changes, stale configuration/results, worker lease recovery, exhausted jobs and upgrades with persisted operations. Metadata, search and episode-scope cache checks change provider credentials, origin and options, reject disabled integrations and bypass stored responses when caching is disabled. The production smoke check includes a disguised concat file alongside the valid movie and verifies only the movie is indexed.

The focused smart-playlist case scans real music, persists library/title rules, changes favorite membership, rejects stale edits/deletion and serves transcoded audio selected from the evaluated playlist. It writes `test-results/container-smart-playlists.json` and cleans up its isolated schema, containers and volumes.

`pnpm test:containers:music-metadata` verifies artist and album edition edits against the production image. It checks revision conflicts, unchanged rescanning, current-source restoration through history, viewing-only device rejection, protected-library exclusion and unchanged original FLAC bytes. Evidence is written to `test-results/container-music-metadata.json`.

`music-application-role.mjs` exports the corresponding Compose application-role check. The Compose fixture supplies its command adapter, authenticated HTTPS request function and PostgreSQL inspection connection. The check creates a real FLAC with the production worker, indexes it as `foxytail_app`, edits both entities and restores history. It writes `test-results/music-compose-application-role.json`.

The episode-filename check scans seasonal ranges and anime absolute numbers through the production worker, verifies file provenance and explicit NFO precedence, leaves partial numbering and resolution-only filenames for review, and compares directly served bytes with the original. It uses the same non-root containers, read-only runtime and trusted HTTPS fixture and writes `test-results/container-episode-filenames.json`.

The production smoke check also starts metadata previews and refreshes through the API, waits for the separate worker to publish them, cancels queued work, and checks merged provenance. Provider responses for this deterministic check come from explicitly seeded synthetic cache entries. Set `FOXYTAIL_TEST_LIVE_ANILIST=true` to additionally qualify a real public AniList metadata fetch and connection check through the worker. It also pauses publication of a real response, changes its integration, verifies rejection without a result, then fetches with the changed configuration. Caching is disabled for the live check; its reference, title and fetch time are included in the evidence.

The test-only temporary mount permits execution of copied encoders for the binary-replacement regression. These tests qualify the exercised software paths. Hardware encoders, HDR, physical filesystems/devices, and restricted-role deployment/recovery require their separate checks.
