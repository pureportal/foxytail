# Architecture decision records

**Project:** Media Platform · **Status:** proposed, not implemented · **Review cutoff:** 2026-10-11

[Product specification](PRODUCT_SPECIFICATION.md) · [Performance-first client architecture](CLIENT_PERFORMANCE_ARCHITECTURE.md) · [Technical research](TECHNICAL_RESEARCH_2026.md) · [Benchmark protocol](BENCHMARKING.md)

These decisions prioritize an **Apache-2.0, fully self-hosted system**, a **shared React/TypeScript product with platform-optimized renderers and native media pipelines**, and media quality on modest server hardware. “Accepted for planning” means the implementation direction is selected; it does **not** assert that software, CI, APKs, Windows installers, or benchmarks exist today.

Records use the format: context, decision, rejected/deferred alternatives, consequences, test gate, revisit trigger. Every deployment-facing technology must be requalified against supported devices and compatible patch releases.

## ADR-001 — Share application logic, not one playback/UI renderer

- **Status:** Accepted for planning (supersedes the original single-DOM/Tauri-on-Android proposal as of 2026-10-11); **not** physically benchmarked.
- **Context:** Performance and proper utilization of hardware video decoders, Android TV focus, native audio sessions, HDR and background playback have priority over 100% React DOM component reuse. React Native does not itself decode video, but gives the Android application direct, testable access to platform media services and rendering surfaces. Google recommends Media3 `SurfaceView` over `TextureView` due to frame pacing and potentially much lower power consumption.
- **Decision:** One monorepo with **shared TypeScript API SDK, generated contracts, auth, server selection/QR pairing, business rules, user-visible playback state, metadata/request features, headless view-models, design tokens and tests**. Use **React DOM 19.3 + Vite/Oxc + Tailwind 4 + shadcn/ui** for the **web** and a **Tauri 2.12 Windows** app. Use **React Native 0.87.1 / `react-native-tvos 0.87.1-1`** for **Android mobile and Android TV**, sharing that native tree, with TV-focused navigation/manifest/remote handling. Native app UI primitives, layout and virtualization remain renderer-specific; shadcn DOM components cannot be reused unchanged. Respect the React versions supported by each React renderer; RN 0.87 is not assumed compatible with every web React patch. See [platform ownership](CLIENT_PERFORMANCE_ARCHITECTURE.md).
- **Alternative rejected for default:** One Tauri/WebView UI and playback runtime across all clients; maintaining a separate full Android Java/Kotlin UI; React Native Windows as the first Windows media host.
- **Alternative retained for measured comparison:** A single Tauri DOM renderer with a **qualified, security-audited native Media3 video plugin**. `get-air/tauri-video-plugin` 0.4 shows technical promise but does not yet have sufficient independent hardware/TV/HDR evidence to displace the RN baseline.
- **Consequences:** Two renderer implementations where needed, two bundlers (Vite/Rolldown/Oxc **web/Windows**, Metro/Hermes **Android/TV**), different packaging lifecycles. Share features and tokens first; only share visual primitives if profiling and accessibility checks confirm equivalence. Do not send frames through the JS bridge, Tauri IPC or React state.
- **Test gate:** Matrix on a low-powered 4K TV, mainstream 4K HDR TV, mid-range Android phone, iGPU Windows laptop, and dGPU desktop; genuine hardware-decoder name, dropped frames, TTFF, seeking, full-device power, native remote focus, HDR, passthrough, offline and lock-screen controls. Test the same content/network against a Tauri Media3 challenger; retain RN unless Tauri matches all hard requirements and offers lower verified maintenance overhead.
- **Revisit:** Comparative, reproducible hardware-in-the-loop results overturn the choice, or the RN/TV fork fails support/compatibility gates.

## ADR-002 — Stable compiler pipeline, experimental optimization by opt-in

- **Status:** Accepted for planning.
- **Context:** Fast transformations and type-checking improve development but don't speed up video decoding. New compiler and formatter options have uneven maturity.
- **Decision:** Use **Vite/Rolldown/Oxc only for React DOM web/Windows** and **Metro/Hermes (plus RN-required transformations)** for React Native. Use Oxlint with compatible stable type-aware TS7 rules and independent TS7 type-check for shared packages; pin and validate Oxfmt beta. Evaluate the **Oxc-native React Compiler** as a *separate experiment*, rather than enabling it for all builds. Enable Vite 8.1 bundled-dev mode only after deterministic HMR and dev-start tests. Lock production and build dependencies by digest/version.
- **Alternative deferred:** Babel-by-default, SWC-based alternate React pipeline, compulsory experimental React compiler, replacing TypeScript checks with lint alone.
- **Consequences:** Additional CI job to compare baseline and compiler builds, app output and behavior. Existing TS config, plugins and schema generation must be tested against TS7; native Metro/React/Hermes peer-version compatibility is independently locked. Use appropriate TS configurations and platform-specific bundle budgets.
- **Test gate:** cold/warm build, type-check and lint durations; TS diagnostics parity; app boot and HMR; hook semantics; Android/TV focus and virtualization; independent web/native bundle bytes and p95 interaction latency on low-powered devices. Vendor speedup numbers are *not* project results.
- **Revisit:** A stable native compiler materially improves measured app runtime or total build time with no regressions.

## ADR-003 — Rust modular server with PostgreSQL as durable control plane

- **Status:** Accepted for planning.
- **Context:** Home operators should not be required to deploy a cluster, broker, cache and search engine. Long-running library scans, imports and FFmpeg tasks must not block requests or corrupt library state.
- **Decision:** Use Tokio/Axum, typed SQLx queries and PostgreSQL **18.6 / 18.x** as the production reference. Keep modules for authentication, catalog, metadata, requests, acquisition, workers, playback and notifications within a modular service. Provide distinct worker executable/process where resource isolation helps, backed by a Postgres job table, `FOR UPDATE SKIP LOCKED`, leases, attempts and an outbox where side effects matter.
- **Alternative deferred:** Required Kubernetes, distributed microservices, always-on Redis/Kafka, distributed Elasticsearch, Postgres 19 beta for production.
- **Consequences:** Database migrations and import reconciliations must be designed for at-least-once work. Slow FFmpeg jobs get hard memory/CPU/time quotas, cancellation and process supervision. A crash after an external SAB submission but before DB commit must reconcile by idempotency/fingerprint rather than resubmit blindly.
- **Test gate:** interruption/restart/retry fault tests, DB backup+restore, migration downgrade/forward expectations, directory unavailability, failed provider requests, concurrent submissions and multiple playback sessions under scanner load.
- **Revisit:** Measured queue contention or cross-machine requirements justify an extra service, or PostgreSQL 19 reaches general availability and passes restore and compatibility tests.

## ADR-004 — Streaming protocol: direct HTTP Range, otherwise HLS/fMP4

- **Status:** Accepted for planning.
- **Context:** Typical libraries contain MP4, MKV, HEVC/AV1/H.264, mixed audio and subtitle formats. Converting everything hurts startup time, battery and home-server concurrency. No current universal browser codec matrix exists.
- **Decision:** Implement a deterministic playback planner:

  1. Select an already compatible stored media version and direct-play it with an authenticated **Range** request.
  2. If codec-compatible but container-incompatible, **remux** into a compatible file or HLS/fMP4 without re-encoding.
  3. If only audio is incompatible, transcode just audio while copying video where the muxing/container path permits.
  4. If video, bitrate or HDR requires conversion, start a bounded on-demand transcode and expose an HLS/fMP4 manifest, segments, track mappings and a cancelable session.

  Use HTML `<video>`/`<audio>` for **browser** direct play and Shaka Player **5.2.x** for **browser** adaptive HLS; use **Media3/ExoPlayer 1.11** through Kotlin player/service components for **Android/TV**, with `SurfaceView` as the default video output; use **GPU-native Windows player candidate** (e.g. libmpv/D3D11VA, conditioned on licensing and HDR/compositor gates) for Windows where hardware tests justify it, and retain browser fallback. FFmpeg **9.0.2** remains a supervised server worker. Every player implements a common TypeScript `PlaybackEngine` contract and reports precise codec/profile, output-route, subtitle and device capabilities. Use H.264/AAC compatibility output, HEVC or AV1 when the target can genuinely decode the delivered format. For compatibility and CDN/proxy cacheability, direct streams use valid RFC 9110 `206`, `416`, `Content-Range`, `Accept-Ranges`, `If-Range` and `HEAD` behavior.
- **Alternative deferred:** Universal on-demand AV1 encode, **AV2 production output (despite the finalized 2026 specification)**, DASH-by-default, WebCodecs decoder rewrite, mandatory bundled GPL libmpv, copying decoded frames through React or Tauri IPC, experimental Media over QUIC for VOD.
- **Consequences:** The server must probe sources and accurately explain direct/remux/audio/video transcode decisions. Segment cache keyed by source version, stream profile, subtitle/audio track, and permission scope; bounded startup latency and disk quotas; clear ownership of cancellation and cleanup.
- **Test gate:** codec/container matrix, rare fonts/ASS/PGS/VobSub, 10-bit/HDR, seeking near keyframes, multiple viewers, chunked/Ranges from native and web clients, reverse proxy correctness, Media3 decoder/SurfaceView proof, Windows compositor/HDR tests, fallback when a hardware encoder is missing.
- **Revisit:** A named device class demonstrably benefits from DASH, a different native player or a new standardized browser path; AV2 has broad, verified encoder and target-decoder availability, legitimate license/binary distribution and representative real-device benchmarks.
- **Primary sources:** [HTTP semantics RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), [Shaka](https://github.com/shaka-project/shaka-player), [Apple HLS authoring](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices/), [FFmpeg](https://ffmpeg.org/download.html).

## ADR-005 — Playback quality measured by QoE, not codec headlines

- **Status:** Accepted for planning.
- **Context:** Peer-reviewed BOLA (2016) and Pensieve (2017) show the importance of rebuffering, visual quality and adaptation. Their results cannot be directly transferred to our player/device/network mix. Netflix VMAF v1 (2026) offers updated perceptual-quality research but is not a universal HDR/subtitle metric.
- **Decision:** Keep Shaka's mature ABR algorithm for the browser first; let Media3 apply its own qualified track selection and telemetry on Android/TV. Instrument time to first decoded frame, time to first audio, startup/rebuffer events, seek recovery, dropped frames, decode errors, direct-play ratio, transcoding real-time factor and CPU/GPU/RAM/power where available. Conduct offline codec experiments using VMAF v1 and complementary SSIM plus human checks. Do not claim the product is faster or “state of the art” until reproducing a defined result.
- **Alternative deferred:** Custom ML ABR, automatic real-time quality scoring for every play, mandating AV1 for all sources.
- **Consequences:** Requires a consent-respecting **local** diagnostics mode that redacts media titles and protected-library context. Benchmarks cannot be reported without exact source corpus, software, hardware, clients and multiple measurements.
- **Test gate:** Follow [BENCHMARKING.md](BENCHMARKING.md) across playback profiles and network impairment, including low-power Android TV and fallback paths. Quality must not regress for inaccessible captions or reduced-motion UI.
- **Revisit:** Controlled comparison finds statistically meaningful QoE improvements from a new ABR or player algorithm on supported devices.
- **Primary research:** [BOLA](https://arxiv.org/abs/1601.06748), [Pensieve](https://web.mit.edu/pensieve/), [Netflix VMAF](https://github.com/Netflix/vmaf).

## ADR-006 — Self-hosted endpoint, QR invites and TV code approval

- **Status:** Accepted for planning.
- **Context:** There is no central server directory, account service, relay or forced vendor cloud. Remote and local URLs are user configured, and remote-only TV devices may lack a keyboard or camera.
- **Decision:** Manual server URL is mandatory. The server exposes a signed/non-secret server identity document only after normal TLS verification. LAN discovery (mDNS/DNS-SD) is optional and untrusted. The web app and API share a first-party origin behind a reverse proxy; Tauri clients have explicit CSP/CORS rules. Bootstrap QR codes may contain a selected HTTPS origin and short-lived, single-use authorization request but **never a lasting bearer token**, raw password, PIN, media URL or database secret. TV uses a short-lived device-code pending authorization that must be explicitly approved on an already authenticated device, with polling intervals, expiry, replay protection, scope limitation, cancellation and device revocation. Multiple server profiles are permitted.
- **Alternative rejected:** One shared API key printed as QR, vendor-owned central pairing service, default public HTTP pairing, treating LAN discovery as proof of trust.
- **Consequences:** Show precise certificate and origin identity during pairing; never silently downgrade HTTPS. Do not open arbitrary client-provided URLs via privileged Tauri commands. Keep token storage platform-secure and never expose long-lived credentials via video segment paths.
- **Test gate:** token leakage/referrer logs, QR replay, TV code brute force, wrong server origin, cert rotation/HTTPS reverse proxy, offline reconnect, guest network, scoped token revocation and Android local-network permission variations.
- **Revisit:** An independently reviewed peer-to-peer/relay transport becomes an explicitly optional requirement, with continued zero-cloud core functionality.
- **Primary source:** [RFC 8628 device authorization](https://www.rfc-editor.org/rfc/rfc8628.html) (inspired but not automatically compliant with its OAuth roles), [Tauri CSP](https://v2.tauri.app/security/csp/).

## ADR-007 — Protected/adult libraries require full isolation, not CSS hiding

- **Status:** Accepted for planning.
- **Context:** Hidden media can leak from search results, cast menus, thumbnails, notifications, metadata cache, device now-playing, screenshots, segment URLs and server logs. A PIN prompt alone is not authorization.
- **Decision:** Enforce account/profile permission for every resource, plus a short-duration elevated library unlock. The hide toggle is a **presentation preference**, separate from permission. Deny protected items by default in global results, autocomplete, recommendations, playlists, APIs, logs, notifications, widgets and offline downloads. Prevent server/caching proxies from sharing protected artwork or manifests. Require extra re-auth for access and lock session on profile switch, expiry and revocation; admin policy may forbid protected offline copies/casting entirely. Do not send adult metadata or artwork to providers whose terms prohibit it.
- **Alternative rejected:** Client-side filtering only, universal administrator bypass in every user view, adult content excluded from security audit, security by obscurity via hidden settings.
- **Consequences:** Need multi-tenant/role-aware queries and explicit access policy on caches, jobs, storage and searches. A lock must invalidate elevated grants and outstanding playback entitlements, not just close a dialog.
- **Test gate:** cross-user request and URL guessing, notifications, restart/signed-out view, image variants, chapter previews, SSE, background audio controls, backup/log exports and device sharing.
- **Revisit:** A formal audited authorization model improves confidentiality without harming lawful self-hosted functionality.

## ADR-008 — Metadata providers are adapters, not the identity source of truth

- **Status:** Accepted for planning.
- **Context:** TMDB, TheTVDB, AniDB, MyAnimeList, MusicBrainz and future providers overlap but have different identifiers, licensing, rate limits and mapping structures. Anime numbering is especially non-isomorphic to season/episode conventions.
- **Decision:** Internal canonical `media`, `edition`, `series`, `season`, `episode`, `person`, `release`, `recording` and `library_item` IDs never equal a single third-party ID. A plugin adapter declares capabilities, media classes, supported fields, attribution, legal usage, credential settings, rate limits and identity/mapping rules. Persist field provenance, match confidence and admin overrides. Provider failures and rate limiting do not block local playback. Dedicated mapping tables handle season order, absolute numbering, OVAs and multi-episode files.
- **Alternative deferred:** Hard-coding all metadata behavior around TMDB identifiers, fully automatic unchecked renaming, freeform generated metadata downloaded from arbitrary untrusted code.
- **Consequences:** Need provider-specific schema contracts and queue budgeting; sandbox untrusted provider extensions before offering third-party plugins. Keep provider content legal and attributable.
- **Test gate:** migrations of provider IDs, ambiguous anime match, renamed series, conflicting licenses, API outage, forced rescan without clobbering manual corrections, duplicate images and restricted results.
- **Revisit:** A documented extensibility contract stabilizes sufficiently to safely support out-of-process third-party metadata plugins.

## ADR-009 — Requests and acquisition are explicit state machines

- **Status:** Accepted for planning.
- **Context:** Users want integrated movie, anime, series and music requests and downloads through SABnzbd, optionally discoverable releases through user-configured indexers/Prowlarr. A download response does not equal an imported, playable file.
- **Decision:** State transitions are `requested → approved → searching → selected → submitted → downloading → verifying → importing → available`, with explicit waiting, failure, cancellation, reapproval and retry branches. Approval and wanted profiles are independent from quality/release scoring. SABnzbd submission uses adapter version negotiation and persisted external IDs; periodically reconcile incomplete or unknown status. Run path traversal, archive extraction, file type/extension and symlink validation before moving downloads to managed libraries. Prefer hardlinks/atomic renames on same filesystem when allowed; never delete source content on unverified imports.
- **Alternative deferred:** Bundling public indexers, uploading access credentials to a vendor server, blind scan of all files after every completed download, implicit “available” status at SABnzbd completion.
- **Consequences:** Need explicit job idempotency and audit logs with redacted credentials, duplicate-request policies and user-controlled lawful source configuration.
- **Test gate:** SAB API outage, restart mid-import, malicious archive names, crossed filesystem, scanner contention, same request from two users, mismatched media identities, rename rollback and permission failure.
- **Revisit:** Additional download managers or distribution protocols are required by users and can meet the same legal and security contract.

## ADR-010 — Apache-2.0 source license with audited media-tool boundaries

- **Status:** Accepted for planning.
- **Context:** The user selected Apache-2.0 and direct APK distribution; the ecosystem includes binaries and libraries that may be LGPL, GPL, patent-constrained or governed by separate metadata and media terms.
- **Decision:** License first-party authored code under [Apache License 2.0](../LICENSE). Publish FFmpeg as a **separate, pinned, build-configuration-audited process/binary**; retain license notices and obligations of the actual build and distribution. Do not ship GPL-licensed libmpv in an Apache-branded Windows installer without a documented, counsel-reviewed redistribution plan; evaluate explicit LGPL-build eligibility or a licensed alternative. **Media3 native Android modules are planned default playback components**; audit AndroidX/Media3 and each third-party native library in the actual APK. Windows native player choice remains gated by both license and performance. Generate an SBOM for every container, installer and APK, including transitive dependencies and binary codecs. Google Play publication is **not** an acceptance requirement; direct APK sideloading does **not** waive copyright, codec patent, license or privacy obligations.
- **Alternative rejected:** Claiming Apache-2.0 makes third-party FFmpeg builds Apache-compatible, applying Apache terms to upstream data/artwork, treating store-free distribution as license-free.
- **Consequences:** Some optional codec/hardware acceleration profiles may be unavailable in a distributable “default” binary; provide build-time reporting and explicit third-party notices.
- **Test gate:** legal/SBOM review, FFmpeg `-buildconf`, library license scanner, copyright/NOTICE audit and signed release artifact verification.
- **Revisit:** A confirmed redistributable native playback plugin meets legal and technical requirements.
- **Primary source:** [FFmpeg licensing](https://ffmpeg.org/legal.html), [mpv licensing](https://github.com/mpv-player/mpv/blob/master/Copyright), [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

## ADR-011 — Minimal self-hosted Compose with optional GPU/remote components

- **Status:** Accepted for planning.
- **Context:** A complete home setup must be installable without Kubernetes and without a frontend Node process; it must tolerate intermittent metadata-provider internet access and failed media mounts.
- **Decision:** Compose includes PostgreSQL, a Rust server, supervised worker and static React-web/reverse-proxy service; migration job ensures schema readiness. All media mounts are explicit, with read-only defaults for unmanaged folders and separate import destinations. Expose only the proxy to the network by default. Store DB passwords/other secrets in Compose secrets or equivalent files, never frontend assets. GPU support is an optional profile. Support LAN HTTP only for consciously restricted local/test environments; authenticated production access should use user-managed HTTPS/reverse proxy or a trusted VPN. Provide restore and maintenance commands as tested scripts before calling an image “ready to deploy”.
- **Alternative deferred:** Built-in public tunnels, mandatory cloud identity, Redis broker, always-on metrics collector, automatic public router port forwarding.
- **Consequences:** Existing media paths, NAS mounts and OS UID/GID ownership require explicit configuration and safe failure modes. The server must never purge catalog entries because a remote mount is temporarily unavailable.
- **Test gate:** first-run migration, NAS missing/reappearing, restart after power loss, DB recovery, backup consistency, cert configuration, path read permissions, GPU acceleration fallbacks and upgrade rollback.
- **Revisit:** Data demonstrates a supported audience actually needs a different packaging model.

## ADR-012 — Release supply chain and reproducibility before feature expansion

- **Status:** Accepted for planning.
- **Context:** Signed APKs, Windows installers and image releases must be traceable, and the prototype must not pretend build instructions are already functional.
- **Decision:** GitHub Actions runs Vite/Oxc web/Windows jobs **and** independent Metro/Hermes/Gradle RN mobile and TV jobs; its matrix produces architecture-specific Rust server images, a static web image, Windows Tauri artifacts, **React Native Android mobile APK**, and **React Native TV Android TV APK** (built and signed as independently qualified variants). All user-visible builds from a tag include version, source commit, dependency lockfile resolution, SBOM, changelog, artifact checksums, and signatures/attestations where practical. CI jobs cover lint/types, Rust formatting/lints/tests, migration rehearsals, a legal/copyright scan and smoke playback. Keep credentials as narrowly scoped CI secrets and do not execute untrusted pull-request code with signing privileges.
- **Alternative deferred:** Self-hosted mandatory proprietary CI, automatic Google Play publication, unsigned artifacts passed off as trusted, benchmark results without reproducible harness.
- **Consequences:** Platform runners and Windows/Android signing increase CI complexity; never embed signing secrets in public artifacts. Hardware-in-the-loop TV/HDR runs may happen on controlled test devices rather than public hosted runners.
- **Test gate:** install/launch produced artifacts, verify signature/manifest and digest, verify no credentials, rollback a failed container release, compare build provenance with tagged source. Follow [benchmark protocol](BENCHMARKING.md) for performance claims.
- **Revisit:** New distribution targets arise or stronger standardized provenance methods become available.

## ADR-013 — Security boundaries for Tauri Windows and React Native Android

- **Status:** Accepted for planning; no packaged-client penetration tests performed.
- **Context:** The server address is user-configured, and the Windows desktop UI runs in a potentially privileged Tauri WebView, while Android/TV have native modules with OS media, discovery, storage and network access. A paired server is a data source, **never trusted application code**.
- **Decision (Windows):** Use patched **Tauri 2.12.x** with the [2.11.1 origin/ACL fix](https://v2.tauri.app/release/tauri/v2.11.1/). Test [`limitNavigationsToAppBoundDomains`](https://v2.tauri.app/release/tauri/v2.12.0/) and do not grant privileged IPC to remote origins. If the native HTTP plugin is genuinely required, use [2.7.0+](https://v2.tauri.app/release/http/v2.7.0/), tightly scoped allowlists and `plugins.http.scopeRedirects: true`. External pages open outside the privileged app surface.
- **Decision (Android/TV):** Use signed React Native APKs with allowlisted native modules, least-privilege Android permissions, scoped per-server secure credentials and native HTTPS/TLS validation. Kotlin Media3 reads authenticated, short-lived playback URLs, not SABnzbd/provider master credentials. Verify all native HTTP and deep-link redirects; do not accidentally persist protected-library titles into `MediaSession` notifications, recents, task snapshots, shared storage or logs. Do not fetch/execute JS bundles from arbitrary paired servers in release builds.
- **Alternative rejected:** Unbounded Tauri HTTP or native bridge access; automatic LAN HTTP downgrade; remote JavaScript bundle loading without a separately designed trusted-update mechanism; trusting mDNS/QR as TLS identity.
- **Consequences:** Distinct negative test sets for desktop IPC and mobile deep links/media sessions, secure Android offline files and profile switching. Old Tauri **Android** Movies-dir migration does not apply to the new RN build; retain it only when testing the optional challenger.
- **Test gate:** Windows IPC/redirect SSRF/local-origin tests, RN pairing deep-link injection, JNI/native module argument validation, certificate changes, unauthorized media-session notification leaks, OS backup/storage behavior, offline revocation, 302/307/308 native redirects and profile/server switching.
- **Reference:** [Threat model](SECURITY_MODEL.md), [hardware/client architecture](CLIENT_PERFORMANCE_ARCHITECTURE.md), [benchmark protocol](BENCHMARKING.md).

## ADR-014 — Measured encoder selection over newest-codec defaults

- **Status:** Accepted for planning; no first-party performance results yet.
- **Context:** AV2 bitstream v1.0 was finalized in 2026, but [AV2's CMAF/ISOBMFF binding was a Working Group Draft in September](https://aomediacodec.github.io/av2-isobmff/main/index.html). A newer codec can yield better lab compression without usable decoders on Windows WebView2 and Android TV.
- **Decision:** Prioritize direct play, file HTTP Range, HLS/fMP4, remux, and only required audio/video conversion. Default compatibility output to H.264/AAC, use AV1/HEVC when negotiated and qualified. **Do not put AV2 in production output profiles** until software/decoder availability, HLS/MSE interoperability and licensed shipping toolchains are empirically qualified. Use the [2025 ACM HAS review](https://athena.itec.aau.at/2025/03/acm-tomm-http-adaptive-streaming-a-review-on-current-advances-and-future-challenges/) to justify measuring QoE/energy and the [2025 GPU encoder study](https://arxiv.org/abs/2511.18686) as a method input, **not product results**.
- **Alternative rejected:** Re-encode all stored media to AV1/AV2 immediately, deploy experimental Media over QUIC as default VOD, assume a single GPU encoder benchmark transfers to NAS CPUs or all TV chipsets.
- **Test gate:** Reproducible [P-06 end-to-end QoE/energy](BENCHMARKING.md), HDR/audio/subtitle correctness, codec-profile/hardware-decoder matrix, thermal measurements and signed toolchain licensing audit.
- **Revisit:** Tested Windows/Android/TV hardware support and reference software demonstrate a meaningful measured quality, storage and energy benefit.

## ADR-015 — Native video surface and server-wide hardware resource policy

- **Status:** Accepted for planning; model/device performance unknown.
- **Context:** Android documentation says `TextureView` can consume up to 30% more total playback power than `SurfaceView` **on some devices**, while decoder/renderer compatibility varies by codec, TV chipset, HDMI audio route and HDR output. On-demand transcoding can monopolize server GPUs during playback.
- **Decision:** Media3 `PlayerView` `surface_view` is the Android/TV **default**. Device-qualified `TextureView`, tunneling and audio offload remain explicit choices, not universal flags. The Windows player should use GPU-native decode/render where technically and legally qualified; browser Shaka remains appropriate for web. The server chooses direct play -> remux -> audio conversion -> hardware/video transcode; track **decode path**, VRAM, frame copies, throughput, QoE, power and thermal health. Reject a GPU profile that degrades the whole system; preserve bounded CPU fallback and playback-job priority over scanning.
- **Consequences:** Add native per-platform performance telemetry and reproducible reference-device labs; no best-ever performance claims from upstream vendor benchmarks. Media3 and libmpv/Windows bridge are not interchangeable binaries or licensed as project source.
- **Test gate:** [P-04, P-07 and P-08](BENCHMARKING.md), representative 4K/HDR/anime ASS subtitles, multi-stream pressure, energy, Android `MediaSessionService`, TV tunneled/non-tunneled render, lossless music gaplessness, receiver passthrough.
- **Revisit:** A different engine/surface exceeds the native baseline on the fixed hardware matrix with equal feature/security coverage and reasonable maintenance cost.

## ADR-016 — One decision pipeline, named profiles and template naming

- **Status:** Accepted.
- **Context:** Release ranking was a fixed tier plus a few filters, each request carried its own copy of the policy, and folder and file names were hard-coded in the import path. Season packs need ranking and import rules that understand coverage rather than single titles.
- **Decision:** All ranking goes through `integrations::indexer::judge::evaluate`, used by searches and by the profile tester, so a test result is the real result. A decision profile is a named `ReleasePolicy` whose empty fields keep the built-in judgement. A monitor linked to a profile stores the resolved policy and is recalculated when the profile changes, which also cancels pending automatic selections. Custom rules use the `regex` crate, whose matching time is linear, with a compile size limit. Names are rendered from `naming::template`; the built-in layout is expressed as the default templates, so there is one renderer, and only customized kinds are stored. `<` and `>` are illegal in Windows file names, so they delimit optional sections.
- **Consequences:** Automatic pack imports skip files that are outside the request, unnumbered, duplicated or already owned, and record each skip; identity conflicts still stop the import. The source folder is kept when a file could not be numbered. New templates apply to new imports only; existing files are not renamed.
- **Alternative rejected:** Upgrading an owned release in this slice. It needs its own request state and an explicit policy for removing library files, and the import pipeline is deliberately non-destructive.
- **Test gate:** `judge`, `rules`, `naming`, `pack_numbering` unit tests; `tests/e2e/season-packs.spec.ts`; `tests/e2e/decision-suite.spec.ts`.
- **Revisit:** Upgrade cutoffs and renaming existing files.

## Change control and priority

The highest-priority risk-reduction order is:

1. **Prove Media3/`SurfaceView` under React Native** on real phones/TVs; separately prove Windows GPU-native video composition with Tauri and a license-qualified player. Benchmark a Tauri/Media3 challenger fairly rather than banning it.
2. **Prove streaming planner correctness** and a reproducible source corpus before benchmarking codec optimizations.
3. **Prove security boundaries** for token/QR pairing, device codes, native module permissions, protected libraries, media sessions and playable streams.
4. **Prove reliable jobs/storage** through SABnzbd outage, filesystem failure and PostgreSQL restore tests.
5. **Prove deliverability and source licensing** with signed RN Android/TV APKs, Windows artifacts and containers, then publish.


Each ADR moves to **Implemented** only after linked tests and code exist. Document deviations and superseding ADRs rather than rewriting history; recheck fast-moving dependency and OS version claims at each release.
