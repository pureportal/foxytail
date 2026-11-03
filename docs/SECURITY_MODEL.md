# Security and threat model — Media Platform

**Cutoff:** 2026-10-11 · **State:** planned requirements and acceptance tests, **not** audited implementation.  
[Product specification](PRODUCT_SPECIFICATION.md) · [Architecture decisions](ARCHITECTURE_DECISIONS.md) · [Native client decision](CLIENT_PERFORMANCE_ARCHITECTURE.md) · [Benchmark/qualification plan](BENCHMARKING.md) · [Technical research](TECHNICAL_RESEARCH_2026.md)

## 1. Scope, assets and principles

This is a **fully self-hosted** multiuser media service. Users choose their own server, and **React DOM/Tauri is used for Windows**, while **React Native with Media3 and TV-specific native integrations is used for Android/Android TV**. They share application contracts and state logic, not a common UI renderer or decoder. No vendor-hosted authentication, relay, catalog, public discovery or Google Play distribution is required.

Protect:

- Administrative, user and device authentication tokens; pairing invitations/codes; PIN verifiers; encryption and release-signing keys.
- Media-library paths, private artwork, filenames, titles, content relationships, personal profiles, watch/listen history and search history.
- **Restricted adult-library data** including derived items: people and credits, collection/genre counts, recommendations, subtitles, chapter names, encoded thumbnails, keyframe sprites, manifests, segments, search suggestions, download status and playback progress.
- SABnzbd, indexer, metadata-provider and reverse-proxy credentials; downloader job IDs and webhook endpoints.
- Filesystem mounts, user-created metadata, media process limits, downloadable APK/installer update channels and backups.

**Trust boundaries:** (1) Browser/packaged React and JavaScript-visible state are untrusted even if authenticated. (2) Windows Tauri native IPC and Android React Native/Kotlin modules have greater device privilege than ordinary untrusted network data; native Media3 sees playback URLs and OS session state. (3) Administrator-configured media servers and discovered LAN hosts are **remote network inputs**, not trusted app code. (4) Indexers, metadata, SABnzbd endpoints, archive contents, codecs, subtitle fonts and URLs are untrusted. (5) A reverse proxy and storage backend do not automatically enforce account authorization.

The project should adopt **deny-by-default authorization**, per-resource checks, deliberate certificate validation, narrowly scoped device sessions, least-privilege containers and media workers, idempotent state transitions, and privacy-preserving logs. A UI “hide” toggle is not an access-control boundary.

## 2. Prioritized threats and mitigations

| Severity | Threat scenario | Required design control | Evidence / release test |
| --- | --- | --- | --- |
| Critical | Ordinary/locked profile fetches restricted poster, HLS child segment, thumbnail or search suggestion | Server-side authorization on each object, query and derivative; isolated cache keys and `Cache-Control: private, no-store` for protected responses | Full unauthorized-object access matrix, including `Range` and `HEAD` |
| Critical | Allowed Tauri HTTP origin redirects privileged native fetch to localhost, NAS service or cloud instance-metadata service | Do not install HTTP plugin without need; on plugin `>=2.7.0` opt in to `plugins.http.scopeRedirects: true`, restrict destination scope, test DNS/IP changes | Redirect tests using 302/307/308 and disallowed private/reserved targets |
| Critical | A remote page invokes **Windows** Tauri native commands through unsafe origin matching/ACL configuration | Tauri `>=2.11.1` (target tested `2.12.x`), no remote IPC capability, `limitNavigationsToAppBoundDomains` when applicable, deny unused capabilities | Malicious remote origin navigation + IPC attempts, local-origin spoofing |
| Critical | A malicious paired server, QR/deep link, redirected `PlaybackPlan`, or untrusted JS tries to force React Native native modules to access private files/localhost or load executable code | Allowlisted native operations, strict URI validation, HTTPS certificate checks and bound server identity, no arbitrary remote JS bundle, per-server credential partitioning | Malicious deep links/redirects and authenticated media URLs; same-ID different-origin, local subnet/IP and native-file access tests |
| Critical | Directory traversal or symlink import overwrites arbitrary server files | Path canonicalization, archive entry checks, symlink rejection/containment, secure temporary roots, importer-only write capability | Nested `../`, symlinks, archive bombs, hardlink and conflicting-path tests |
| High | Spoofed QR or mDNS result connects device to a phishing server | Show validated HTTPS origin and certificate information; discovery hints only; explicit user decision and confirmation | LAN spoof, same claimed `server_id` on different TLS origin, HTTPS downgrade |
| High | Device code redeemed by unintended account, QR reused, PIN brute-forced | Short lived one-time pair challenges, user confirmation of displayed device, binding to approved origin and requested scopes, throttling, cancellation and revocation | Replay, expiry, guessing, concurrent claims, account switches |
| High | SABnzbd API key exposed via `apikey=` query logs or client | Backend-only adapter; redact URL parameters in proxy/traces/exceptions; encrypted key at rest | Integration traffic capture, structured log/coredump checks |
| High | Malicious metadata-provider/artwork URL pivots through backend to internal network | Per-integration allowlists, scheme and redirect enforcement, IP range restrictions, DNS rebinding defense; separate explicit admin-owned private endpoints | Redirect to `localhost`, `169.254.169.254`, IPv6/link-local and changed DNS |
| High | Client caches/watch notifications reveal previously unlocked restricted media | Restricted no-store, cache partitioning and eviction on relock, hide metadata in notifications/OS now-playing/recent tasks | Profile change, lock, restart, offline and notification test |
| High | Decoder exploit or FFmpeg command injection via hostile file | No shell string interpolation, sandbox/process limits, pinned codecs, restricted protocols and worker access | Crafted media and timeout/fuzz corpus; unexpected network/file-deny checks |
| High | Untrusted PR/release workflow steals signing keys or secrets | Least-privilege CI, separated protected release context, BuildKit secret mounts, pinned trusted actions and attestations | Untrusted fork PR cannot access secrets, audit build provenance |

The severities are project prioritization hypotheses. Refine them during a design review and pre-release penetration test; neither the table nor source-code licensing constitutes a completed security audit.

## 3. Server discovery, TLS and pairing

1. **Manual URL always works.** The client allows an HTTPS URL and multiple profiles with unique `server_id`, configured origin, trust state and displayed name. The web deployment should serve static files, API, media and HLS under a same-origin reverse proxy. Installed shells must enforce per-origin CORS/CSP and media rules.
2. **LAN discovery is optional and untrusted.** mDNS/DNS-SD names, TXT records and HTTP discovery responses are *candidates*, not proof of identity or authorization. A server ID alone is not a trust anchor; never silently adopt an endpoint because a familiar ID is advertised.
3. **TLS is the normal baseline.** Verify hostname, chain and expiry; provide admin guidance for `home.arpa`/private PKI or reachable valid certificates. Do not silently disable validation, accept mixed content or downgrade to HTTP. If an explicitly isolated local test mode permits HTTP, visibly label it unsafe and exclude persistent credentials.
4. **QR onboarding is an invitation, not a bearer login.** It may encode a public server origin/identity and an expiring one-time challenge. **Never encode administrator keys, passwords, restricted-library PINs or long-lived tokens.** Ask the pairing admin to approve the new device, identity and requested scopes. Make codes single-use, cancelable and retry/throttle controlled. A photographed QR is not a permanently trusted credential.
5. **TV device code** follows the *security principles* of [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628.html): short user code, separate high-entropy device code, polling interval/backoff, short expiry, authenticated approval screen and approval binding. Do not claim OAuth-standard compliance without implementing the applicable roles and complete contract. Prevent approval swaps between two servers.
6. **Persist per-server credentials separately.** Switching servers must not forward tokens, `Authorization`, cookies or playback tickets to the newly selected host. Show certificate or identity changes and request reapproval before trusting a replaced server.

**Acceptance test:** Start from a brand-new phone/TV on the same LAN. Discover and manually enter a genuine server; demonstrate a spoofed discovery packet is never silently trusted; approve a QR/device-code request on an authenticated account; verify one-time redemption, revocation and failure after server change.

## 4. Browser, Tauri Windows, React Native and network privilege

**All clients:** A user-selected server is a **remote data origin**, not executable/trusted app code. Metadata, download-server responses, captions, URLs, DRM tags, external links, stored tokens, playback error messages and content-supplied HTML are untrusted. Every native boundary receives validated types and origin-bound short-lived playback tickets. Use authenticated TLS. Never silently trust discovered hostnames or allow a server redirect to forward credentials elsewhere.

**Web:** Keep API, web bundle and authenticated media/HLS on the same configured reverse-proxy origin where possible. Enforce CSP, `SameSite`, CSRF protections and scoped authorization. Do not cache restricted media in Service Workers or public intermediary caches. Verify CORS, referrer and segment URL rules.

**Windows / Tauri:** The local packaged Tauri asset origin is the **only** principal eligible for restricted IPC. Use patched Tauri **2.12.x** with [2.11.1 security fixes](https://v2.tauri.app/release/tauri/v2.11.1/); test `limitNavigationsToAppBoundDomains` as available. Disable remote IPC capabilities and navigate third-party pages in the user's normal browser. Restrict WebView CSP and system-plugin permissions; do not install native HTTP without need. If necessary, [`http@2.7.0+`](https://v2.tauri.app/release/http/v2.7.0/) must have a narrow allowlist and **`plugins.http.scopeRedirects: true`**, with redirect/DNS/SSRF tests. Player bridge must never accept raw shell commands, arbitrary DLL paths, or a JS-specified local file without approved-library checks. Validate window/video-overlay provenance.

**Android / React Native and Android TV:** Production signed JS bundles are shipped with the APK. **Do not enable arbitrary remote Metro/dev-server or OTA JavaScript loading in release builds** without a separately assessed signed-update design. Kotlin native Media3 modules are a security boundary: expose narrow typed commands such as `loadApprovedPlaybackSession(ticket, plan)`, not arbitrary HTTP clients, filesystem access, URL fetchers or file pickers. Native player must accept the approved HTTPS origin and scheme, validate redirects and avoid forwarding `Authorization` across origins. Store refresh tokens in the Android Keystore-backed credential store per server/profile, not `AsyncStorage`; treat signed playback URL parameters as secrets in logs/referrers. Ensure camera/NSD/local-network, storage and notification permissions are requested only when necessary.

**Lifecycle and privacy:** On profile switch, adult-library relock, device revocation or server change, stop the active player, clear native `MediaSession` queue/metadata, scrub notifications and lock-screen now-playing, purge scoped image/offline caches and close background downloads. `SurfaceView` may allow OS screenshot/task-switcher exposure: apply sensitive-screen and recent-task protections on applicable views and test PiP/casting/lock-screen interactions. Media service lifecycle must not outlive granted session scopes. Server rejects fresh fragments after revocation; already buffered/downloaded bytes cannot be retrospectively erased from a disconnected device.

**Offline and networking:** Android app-private, scoped offline storage, checksums, encrypted credentials, restart migration, explicit device quotas and clear offline-expiry policy. Pairing from QR/deep link must display canonical HTTPS origin and require identity approval; mDNS is discoverability only. Native file downloads require explicit path constraints. The old Tauri 2.12 Android Movies-directory migration is relevant **only if the optional Tauri-Android challenger is built**, not a production React Native requirement.

## 5. Protected adult libraries: authorization vs presentation

A user’s **hide** setting only controls UI presentation. Opening the protected library requires server-side permission plus an optional separate unlock (PIN, or a deliberately chosen stronger second factor) scoped to the device/profile and a bounded inactivity lifetime.

- Store PIN verifiers with a password-appropriate KDF (e.g., Argon2id), distinct from account password material. Rate-limit attempts, log security events without the PIN and allow a secure recovery/reset mechanism for the legitimate administrator.
- Apply policy before search, suggestions, recommendations, people, credits, artwork, metadata, progress events, API aggregations, scan counts, external IDs, playlists and download status. Server response uniformity should avoid item-existence leaks where feasible.
- Check `GET`, `HEAD`, `Range`, 206/416, masters/child HLS manifests, fMP4 init segments, media fragments, all audio/subtitle tracks, chapters, fonts, thumbnail and storyboard URLs, download endpoints, and offline license/session creation (if introduced). Authorization must be **per request** or tied to short-lived tickets promptly revoked at relock; cached bytes cannot be retroactively withdrawn.
- Use private/no-store cache directives, cache variation by effective access grants, and profile-scoped client caches. Empty local search indexes, Service Worker caches, **Tauri Windows** previews, **React Native native image caches and Media3 `MediaSession` state**, OS now-playing controls and Android notifications at relock or profile switch. Do not include restricted titles in normal logs, webhooks, DLNA/casting listings or scrobbling by default.
- Restrict content-provider use according to **their own terms**: both [TMDB](https://developer.themoviedb.org/docs/faq) and [TheTVDB](https://thetvdb.com/api-information) prohibit uses involving pornographic content. Adult catalogs default to local metadata or explicitly reviewed alternative services. **An administrator-controlled deployment does not override provider usage terms.**

**Explicit limits:** This scheme does not conceal data from the host administrator, root filesystem access, a compromised trusted client, screen capture, network traffic metadata, or files already downloaded/copied. The UI and privacy documentation must not suggest otherwise.

## 6. Media imports and processing

- SABnzbd's [5.1 API reference](https://sabnzbd.org/wiki/configuration/5.1/api) distinguishes an **NZB-only key** (enqueue only) from a full API key (queue/history). Queue/history reconciliation must run only from the Rust server. Do not expose `apikey` in a React API response or allow credential-bearing URLs into logs/reverse-proxy traces. Parse `nzo_id` deterministically, persist it early and reconcile ambiguous timeouts before retrying submissions.
- Scan completed downloads in a quarantined import staging directory before linking/moving files. Validate archive entry paths, symlinks, decompression size/count, media probing results, movie/series identity confidence, source ownership and permissions. Keep import retries idempotent. Do not run provider-supplied post-processing scripts automatically.
- Isolate transcoding to supervised FFmpeg workers with explicit executable arguments, sandboxed protocols and maximum runtime, memory, temp storage, CPU/GPU sessions and open files. Use an audited, pinned binary; encode licenses and SBOM of actual FFmpeg build configurations independently of the Apache-2.0 main project.
- Probing, preparation, caption extraction and hardware qualification use a shared demuxer allowlist for single-file media and SRT/WebVTT. Playlist/manifest inputs cannot follow additional files through concat, HLS or DASH. Unsupported stored probe metadata is rejected and re-probed on scan, with its playback sessions retired. This restriction supplements process/container isolation; it does not qualify the full hostile-media gate.
- Permit administrator-configured SABnzbd/NAS private endpoints, but this is a **separate, scoped exception** from accepting arbitrary metadata artwork/image/provider redirects. Disable internal-cloud metadata targets and revalidate redirected/resolved destinations.

## 7. CI, signed artifacts and supply-chain provenance

Build/tag/sign server images, Windows installers, Android phone APK and TV APK in separate least-privilege jobs. Restrict signing key access to trusted release refs/approval gates. Treat GitHub pull request input as untrusted; avoid `pull_request_target` secrets misuse and scripts that execute attacker-controlled code with signing privileges.

Publish SHA-256 digests, manifest of source commit/lockfiles, SBOM/license inventory, binary build flags, signatures and provenance where supported. With [Docker Buildx attestations](https://docs.docker.com/build/ci/github-actions/attestations/), public-repository provenance may reveal values in ordinary **build arguments**. Pass secrets using secret mounts and protected CI contexts instead, keep image labels and runtime logs free of credentials, and prove an untrusted PR cannot access them. Pin external CI actions to reviewed commits for sensitive release workflows.

Direct sideloading avoids Google Play requirements, **not** APK tampering, update-channel or licensing responsibilities. Clients must verify any in-app updater's signature and source; disable unverified automatic updating.

## 8. Security test matrix and exit gates

Use the [benchmark/qualification protocol](BENCHMARKING.md) as the test harness. Before a public release, record test ID, case, client/server versions, HTTP method, authentication profile, targeted object, expected and observed status/body/cache policy, trace ID and redacted logs.

| Gate | Required negative tests |
| --- | --- |
| S-01 Pairing | Forged discovery, QR replay/expiry, TV code collision/guessing, identity mismatch after TLS cert change, cancellation, revoked device |
| S-02 Client privilege | Remote webview/navigation IPC attempts, origin spoof, native HTTP redirect to forbidden origin, SSRF through DNS/IP switching |
| S-03 Media authorization | All original media, Range/HEAD, manifests/fragments, sprites/fonts/subtitles, chapter previews and offline download denied while locked |
| S-04 Privacy leakage | Search/counts/artwork/recommendations, logs, screenshots, OS notification/now-playing, browser caches, React Native disk/memory image caches, cast/DLNA listings and exported diagnostics |
| S-05 Integrations | Full vs NZB-only SAB credentials, query-key redaction, indexing/provider URL redirects, outage and timing races, idempotent resubmission |
| S-06 Import safety | Decompression bomb, archive traversal, symlink escape, no-space cleanup, wrong filesystem/ownership, collision and partial-write rollback |
| S-07 Process isolation | FFmpeg hang/CPU/GPU exhaustion, malicious subtitles/fonts, forbidden protocols, aborted sessions, worker restart and proper cleanup |
| S-08 Releases | Third-party license audit, image SBOM/provenance, signature and digest verification, no secret in build args/images, signing isolation |
| S-09 Recovery | Backup/restore with rotated keys, clock skew, stolen/revoked device, failed permission update, all nonessential providers offline |

**Pass/fail rule:** No critical/high security gate may be waived by a UI hide toggle, a successful local-only manual smoke test, or an external upstream benchmark. Record unavoidable security exceptions and mitigation owners explicitly before shipping.

## Primary sources

- [Tauri 2.11.1 security fixes](https://v2.tauri.app/release/tauri/v2.11.1/), [Tauri 2.12.0 changes](https://v2.tauri.app/release/tauri/v2.12.0/), [Android Media3 sessions](https://developer.android.com/media/media3/session/background-playback), [RN TV](https://github.com/react-native-tvos/react-native-tvos), [Tauri HTTP plugin 2.7.0 redirect scope](https://v2.tauri.app/release/http/v2.7.0/), [Tauri CSP](https://v2.tauri.app/security/csp/)
- [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [RFC 8628 Device Authorization Grant](https://www.rfc-editor.org/rfc/rfc8628.html), [RFC 9110 HTTP Range/response semantics](https://www.rfc-editor.org/rfc/rfc9110.html)
- [SABnzbd 5.1 API and credential scopes](https://sabnzbd.org/wiki/configuration/5.1/api), [TMDB terms](https://developer.themoviedb.org/docs/faq), [TheTVDB content use](https://thetvdb.com/api-information)
- [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use), [Docker Buildx SBOM/provenance](https://docs.docker.com/build/ci/github-actions/attestations/)
