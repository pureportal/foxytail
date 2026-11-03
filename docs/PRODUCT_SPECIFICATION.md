# Foxytail

### One self-hosted home for your media, requests, downloads, and playback.

Media Platform is a proposed, fully **self-hosted** media system for movies, television, anime, music, and separately protected adult libraries. It combines a media-server experience inspired by Jellyfin and Emby with request management, automated acquisition through SABnzbd, extensible metadata, and web, Windows, Android, and Android TV clients built on **shared React/TypeScript packages** with **native Android/TV playback and GPU-capable Windows playback**.

**The goal:** install your own server, connect a client by URL, local discovery, or QR/device code, then browse, request, download, and play media with **hardware-optimized client playback and the least unnecessary server conversion**. There is no required hosted account, central directory, or vendor-operated relay.

**License:** [Apache License, Version 2.0](LICENSE) (`Apache-2.0`) for the project’s original source code. Third-party codecs, tools, libraries, and provider content retain their own licenses.

> **Project status: implementation in progress.** The repository includes a Rust server, web application, and native client builds. [Setup](docs/SETUP.md) describes running them; [implementation status](docs/IMPLEMENTATION_STATUS.md) records verified behavior and remaining work. The design below defines the complete target. Performance figures remain acceptance targets until the documented measurements pass. Technology releases and research were rechecked on **October 11, 2026**.

Use the system with media and download sources you are authorized to access. No media catalog, Usenet subscription, indexer account, provider credentials, or DRM-circumvention functionality is bundled.

## Contents

- [Product scope](#product-scope)
- [2026 research update and design decisions](#2026-research-update-and-design-decisions)
- [Technology and client strategy](#technology-and-client-strategy)
- [Performance-first client design](#performance-first-client-design)
- [System architecture](#system-architecture)
- [Self-hosted server discovery and pairing](#self-hosted-server-discovery-and-pairing)
- [Playback architecture](#playback-architecture)
- [Requests, downloads, and imports](#requests-downloads-and-imports)
- [Metadata and extension architecture](#metadata-and-extension-architecture)
- [Music](#music)
- [Protected libraries and privacy](#protected-libraries-and-privacy)
- [Security](#security)
- [Database and API contracts](#database-and-api-contracts)
- [Deployment and operations](#deployment-and-operations)
- [Repository and development](#repository-and-development)
- [GitHub Actions and releases](#github-actions-and-releases)
- [Quality and performance](#quality-and-performance)
- [Research and benchmark documentation](#research-and-benchmark-documentation)
- [Roadmap and additional capabilities](#roadmap-and-additional-capabilities)
- [Licensing and research references](#licensing-and-research-references)

## Product scope

### A unified library

| Area | Target experience |
| --- | --- |
| Movies | Collections, editions, multiple quality versions, extras, chapters, trailers where licensed, watchlists, and resume playback. |
| Television | Series, seasons, specials, alternate episode orders, next-up queues, and monitoring of future episodes. |
| Anime | Original and translated titles, absolute numbering, split seasons, OVAs, specials, multi-episode files, release-group preferences, and styled subtitles. |
| Music | Artists, albums, release editions, recordings, tracks, compilations, playlists, queues, and native background playback. |
| Protected adult libraries | Explicitly enabled, isolated libraries with account permissions, additional unlock protection, and a comprehensive hide mode. |
| Requests | Search across configured providers, request a title or season, obtain approval when required, and follow acquisition through to availability. |
| Administration | Library health, failed matches, download history, playback explanations, storage usage, permissions, backups, and integration diagnostics. |

The everyday interface should provide fast search, continue watching/listening, recently added items, user collections, favorites, language preferences, configurable home sections, and synchronized progress. Recommendations must only use content the active profile may access.

Scanning must support both **read-only existing libraries** and **managed libraries** where the importer may organize files. Automatic renaming, replacement, and deletion require explicit administrator policy. Local playback and browsing must continue when metadata providers or download services are unavailable.

### Product principles

**Playback before features.** Optimize start, seek, subtitle fidelity, audio behavior, and recovery before adding secondary discovery features.

**Share product behavior, specialize the hot path.** Keep a common React/TypeScript domain, SDK, headless features, design tokens, and playback contract. React DOM powers Web and Windows; **React Native powers Android and Android TV with native Media3/ExoPlayer**. Reuse portable components only after renderer-specific correctness/performance tests. Hardware decode, remote focus, protected media surfaces, and native background music outrank pixel-identical component reuse.

**Preserve originals.** Prefer direct playback and reversible metadata changes. Never rewrite a source file merely to make a particular client work.

**Explain decisions.** Show why an item matched, why a release was selected, why playback is transcoding, and why an operation failed.

**Private and self-hosted by default.** The administrator supplies and controls the server URL, storage, accounts, and access policy. No required cloud account, central account broker, advertising, public activity feed, or external analytics. Restricted content must not leak through secondary interfaces.

**One deployable product, not mandatory microservices.** Keep installation small while isolating expensive and untrusted media processing.

## 2026 research update and design decisions

This stack deliberately uses **recent stable releases** where they solve a real problem. An experimental technology is a prototype behind a feature flag, not a production requirement. For evidence, limitations, standards and benchmark comparisons, see the **[performance-first client decision](docs/CLIENT_PERFORMANCE_ARCHITECTURE.md)**, [technical research dossier](docs/TECHNICAL_RESEARCH_2026.md), [reproducible benchmark protocol](docs/BENCHMARKING.md), [architecture decisions](docs/ARCHITECTURE_DECISIONS.md), and [security threat model](docs/SECURITY_MODEL.md).

| Component (checked 2026-10-11) | Recommended baseline | Maturity and decision |
| --- | --- | --- |
| React and language | **React 19.3 + TypeScript 7.0** | Both stable. React 19.3 adds stable View Transitions and Fragment Refs; TS 7's native Go compiler improves large-project checking. Transitions must honor reduced-motion and focus requirements.[^react-193][^typescript-7] |
| Build and design | **Vite 8.1, `@vitejs/plugin-react` 6.1+, Tailwind CSS 4, shadcn/ui** | Vite 8 uses Rolldown/Oxc; v8.1's experimental bundled-dev mode is **off** unless local measurements show a benefit. shadcn components remain copied/shared DOM source, not platform forks.[^vite-81][^vite][^shadcn-v4] |
| Lint, types and formatting | **Oxlint + stable `oxlint-tsgolint` for TS7; Oxfmt (pinned beta)** | Stable type-aware lint rules are available; enable TypeScript diagnostics separately or through the tested Oxlint `--type-check` mode. Oxfmt was still labeled beta at review time: pin and verify on CI.[^oxlint-type][^oxfmt-beta] |
| React Compiler | **Evaluate the Oxc-native compiler in isolation** | React Compiler 1.0 is stable, but the Oxc/Vite integration remains **experimental** (`react({ compiler: true })` with `oxc-transform-react`). Keep it off until UI, hook, bundle and HMR parity tests pass.[^react-compiler][^oxc-compiler] |
| Rust and SQL | **Rust 1.99.0 stable + Tokio + Axum 0.8.x + SQLx 0.9.x** | Rust 1.99 shipped October 1, 2026. Pin a tested toolchain via `rust-toolchain.toml`, use generated OpenAPI 3.1 types, and qualify dependency patches in CI.[^rust-199][^rust-stack][^utoipa] |
| Database | **PostgreSQL 18.6 production baseline** | PostgreSQL 19 was **beta 4**, with RC/GA planned for October 15/29, 2026, respectively; do not put prerelease 19 into the default Compose image.[^pg-186][^pg-19-plan] |
| Server-side media | **FFmpeg 9.0.2 + ffprobe** | Latest published stable 9.0 branch patch at review time. Pin a tested, license-audited binary and encoder build; compare hardware paths on actual target machines.[^ffmpeg-download] |
| Next-generation codec | **AV2 specification v1.0 (watchlist, not default playback)** | AOMedia finalized AV2 in May/June 2026; research shows promising compression efficiency under controlled comparisons, but codec specification maturity is **not** broad browser/TV decoding support. Avoid mandatory AV2 streaming or storing only AV2 copies.[^av2-spec][^av2-icip] |
| Adaptive playback | **Shaka Player 5.2.x + HLS/fMP4** | Stable 5.2 patch line. HTML media direct/range play remains the first choice; Shaka is not an additional decoder.[^shaka-releases][^shaka] |
| Client renderers | **React DOM web/Windows + React Native 0.87 / React Native TV 0.87.1-1 Android/TV** | Choose hardware-native Media3/SurfaceView and platform remote/media services for Android/TV. This is **one product and shared TS packages**, not identical DOM components. Real-device qualification remains mandatory.[^rn-087][^rn-tvos-releases][^media3-surface] |
| Mobile/TV media | **Media3/ExoPlayer 1.11, native `SurfaceView` by default** | Google's guidance reports up to 30% higher device playback power using `TextureView` on some devices; do **not** present this as a universal saving or a measurement of this product. Qualify decoder profiles/HDR/HDMI audio and optional TV tunneling.[^media3-battery][^media3-surface][^media3-111] |
| Windows shell | **Tauri 2.12.x + React DOM**, with qualified native video rendering | WebView2 remains for UI. Prototype libmpv/D3D11 or equivalent native playback early; compositing, HDR and redistributed codec licensing are release gates. A 0.4 Tauri native-video plugin exists but is a challenger prototype, not a production guarantee.[^tauri-212][^tauri-native-video] |
| Native dependencies | **Stable RN/TV pair; media libraries by proven capability** | `react-native-video` v7 is beta and NativeWind v5 for Tailwind 4 is an RC; do not make them production defaults. RN 0.87 native builds use Metro/Hermes, not the web Oxc bundler.[^rn-video-v7][^nativewind-v5][^rn-087] |
| Privileged Windows networking | **Use browser `fetch` in Tauri UI; native HTTP only if justified** | Tauri HTTP plugin 2.7.0 adds `scopeRedirects: true` for allowlist rechecks after redirects. Android RN/Media3 uses a separately scoped native HTTP stack and short-lived media URLs.[^tauri-http-redirect][^tauri-211] |
| AV2 media packaging | **Research-only** | AV2 bitstream v1.0 is final, but ISOBMFF/CMAF binding remained a **Working Group Draft on September 15**. Do not publish AV2-only media or imply out-of-box client support.[^av2-container] |

### Evidence-based priorities

**Playback quality of experience outweighs novelty.** Peer-reviewed ABR research (BOLA and Pensieve) demonstrates the value of balancing quality, rebuffering and buffer occupancy, but does **not** establish that a custom ML bitrate selector would outperform Shaka for a home library. Use its mature ABR implementation first; collect traces before even considering custom logic.[^bola-paper][^pensieve-paper]

**Optimize transcoding objectively.** Netflix's June 2026 VMAF v1 models improve perceptual-quality evaluation. Use model-appropriate **offline** VMAF/SSIM plus human review to compare encoder presets and quality ladders, not to declare a universal winning codec or to run expensive quality analysis in every viewing session. Record the model, picture format, viewing assumptions, and score normalization: the 4K consumer-TV model can report values **above 100**, so raw numbers from different VMAF models must not be directly compared.[^vmaf-v1]

**Keep next-generation web media optional.** The August 2026 Media Source Extensions 2 document is a **Working Draft**, and Shaka's Media over QUIC delivery is **experimental** and does not target VOD in its current support description. A 2025 QUIC streaming study also cautions that different implementations can produce different QoE even for nominally similar transport configurations. Neither MSE2 nor MoQ belongs in the core path for recorded local media without a measured, interoperable benefit.[^mse2][^shaka][^quic-study]

**Treat vendor benchmarks as directional.** Vite documents a 46s-to-6s build improvement at Linear, TypeScript reports roughly 8–12× faster native type checking on tested codebases, and upstream type-aware Oxlint tests report 12–18× over ESLint configurations. Different hardware and workloads make these **upstream results, not measured Media Platform performance**. A peer-reviewed 2025 ACM review considers adaptive-streaming **QoE and energy use**, while a 2025 GPU-encoder preprint compares rate–distortion, real-time throughput and power on selected NVIDIA/Intel/Qualcomm devices. Neither is a benchmark of this project.[^vite][^typescript-7][^oxlint-type][^has-review][^gpu-encoder-paper] The benchmark protocol separately measures build time, direct-play rate, playback QoE and host electricity/thermals.

### Product-level decisions

- **Use a client-rendered Vite SPA for Web and Windows** and **React Native/Metro/Hermes for Android and Android TV**; there is no production Node.js web frontend server. Preserve a single backend, typed API, shared presentation logic and common design tokens, with deliberately specialized native renderers.
- **Choose a small modular Rust system.** Encoders, database operations and disk I/O—not framework request-routing microbenchmarks—are likely to dominate performance. Measure first, then consider special-purpose streaming optimizations.
- **Prefer HTTP Range / `206 Partial Content`** for compatible original files and HLS/fMP4 for remux/transcode. Implement correct `206`, `416`, `If-Range`, and `HEAD` behavior at the proxy and backend; these are interoperability requirements, not optional tuning.[^http-range]
- **Keep AV1 and HEVC as capability-selected formats**, H.264/AAC as compatibility output. AV1 storage/streaming efficiency does not imply that a particular client can hardware-decode the same profile or that on-demand AV1 encoding is affordable. **AV2 is a standards/research watchlist item** pending real-world client decoders, usable FFmpeg toolchain integration and license review, despite promising 2026 lab results.[^av2-spec][^av2-icip]
- **Stay Apache-2.0 for original code.** External binary and codec licensing remain separately enforceable. No Google Play integration or publication is required.

## Technology and client strategy

### Core stack

| Layer | Selected direction | Performance rationale and boundary |
| --- | --- | --- |
| Server | **Rust 1.99.0** (pinned), Tokio, Axum, Tower, Serde | Nonblocking media-plane I/O, bounded worker pools and explicit scheduling; avoid gratuitous per-chunk allocations. |
| Database | **PostgreSQL 18.x + SQLx 0.9.x** | Durable jobs, catalog, API/session metadata and migrations; media bytes remain on storage. |
| Web | **React DOM 19.3 + TypeScript 7 + Vite 8.1/Rolldown/Oxc** | HTML media and Shaka HLS; Tailwind CSS 4 + shadcn/ui for browsing, metadata and administration. |
| Windows | **Same React DOM web bundle in Tauri 2.12** | WebView2 handles UI, but hardware-capable **native video rendering is a phase-zero design goal**. Qualify libmpv + D3D11VA or an equivalent native Windows backend, including HDR surface composition. |
| Android | **React Native New Architecture / Hermes V1** | Use `react-native-tvos` compatible 0.87.1-1 where a shared phone+TV native project is practical; direct APK, native URL/QR/credential integration. |
| Android TV | **React Native TV 0.87.1-1; remote-first views** | Native `Pressable` focus and `TVFocusGuideView`, manifest `LEANBACK_LAUNCHER`, TV controls and multiple device tiers; separate signed TV APK. |
| Android/TV media | **AndroidX Media3/ExoPlayer 1.11**, native Kotlin boundary | **Hardware `MediaCodec` + `SurfaceView`** for qualified videos; native media session for music, optional tunneled TV playback/audio offload, hardware route introspection. |
| Shared TypeScript | `contracts`, `sdk`, `domain`, `features`, `playback-contract`, `design-tokens` | Reuse all business logic and playback decisions; platform-native `.native.tsx` and DOM `.web.tsx` renderers where needed. |
| Styling | Tailwind 4 + shadcn on Web/Windows, tested RN styles/token primitives on Android/TV | Cross-platform UI library (e.g., Tamagui) is a **measured experiment**; no requirement that DOM-only shadcn components run on RN. NativeWind v5 Tailwind 4 remains a pre-release. |
| Tooling | Oxlint/Oxfmt, TypeScript checks in both apps; Vite Oxc on Web/Windows; Metro/Hermes on RN | Oxc lint/format works across packages; **Metro does not become Rolldown/Oxc simply because the repo uses Oxc**. Pin peer React versions per app. |
| Media processing | FFmpeg 9.0.x/ffprobe in supervised Rust jobs | Select hardware decode/encode per machine and benchmark, remux before encode, isolate CPU/GPU/VRAM/disk quotas. |
| API/operations | REST/OpenAPI 3.1 (`utoipa`), SSE; Docker Compose; signed GitHub Actions artifacts | Self-hosted with manually configured server URL, LAN discovery, QR and device-code approval, no store/cloud requirement. |

**Version compatibility:** React Native 0.87.1/TvOS fork 0.87.1-1 use the framework's compatible React version (19.2.3 as declared for the 0.87 line); the Web React 19.3 version **does not override RN peer dependencies**. Pin native Gradle/AGP/Kotlin toolchains independently. The officially supported Expo SDK 57 line maps to RN **0.86**, not 0.87; Expo is an alternate investigated path, not an assumed matching dependency. `react-native-video` v7 remained **beta** and describes TV support as TODO; qualify stable v6, matching `expo-video`, or a thin Media3 native module on actual devices instead.[^rn-087][^rn-tvos-releases][^expo-matrix][^rn-video-v7]

### Four clients; shared React code, different media renderers

| Client | UI and distribution | Default qualified playback target | Platform-specific behavior |
| --- | --- | --- | --- |
| **Web/PWA** | React DOM web app, served through Docker Compose/reverse proxy | HTTP Range direct playback + native HTML media; Shaka Player for HLS/fMP4 | Browser codec policies; `MediaCapabilities`, MSE, browser media session |
| **Windows** | React DOM via Tauri 2, MSI/NSIS installers | **GPU-native Windows player** once D3D11/HDR/overlay passes the spike; HTML/Shaka as fallback | Native window/display/audio-route events, secure credentials, GPU diagnostics |
| **Android** | **React Native** with native Kotlin Media3 module, signed sideloadable APK | **`MediaCodec` hardware decode → `SurfaceView`**, not decoded frames through JS | Background music/media service, audio focus, PiP, native QR scanner, local discovery, downloads |
| **Android TV** | **React Native TV**; separate signed TV APK | **Media3 `SurfaceView`**, native TV decode/display/audio paths, optional verified tunneling | D-pad/Back, focus guides, HDMI/eARC, HDR, 10-foot interface, device-code pairing |

**No universal playback engine is available for these device classes.** A browser adaptive player is not a codec implementation; WebView hardware decode varies with OS versions. React Native is a UI and native-service bridge; **hardware decoding comes from Media3/MediaCodec and the display path**. A faster JS engine does not make HEVC/HDR decode faster. Focus on correct source/container, hardware support, surface/frame pacing and audio sink rather than nominal React FPS.[^media3-battery][^media3-surface][^media3]

### Shared folder and platform contract

```text
apps/
  web/                 React DOM SPA (Vite) also used by Windows Tauri shell
  windows/             Tauri 2 host; native GPU player qualification
  android/             React Native phone + Android TV flavors
  server/              Rust API and media access policies
packages/
  sdk/ contracts/ domain/ features/ design-tokens/ i18n/
  playback-contract/   Typed PlaybackEngine + capabilities + diagnostics
  playback-web/        HTMLMediaElement/Shaka implementation
  playback-windows/    Native surface/player bridge; no decoded-frame JS IPC
  playback-android/    Media3 bridge; native decoder, SurfaceView, MediaSession
  ui-web/              shadcn + Tailwind DOM primitives, Web/Windows
  ui-native/           RN primitives, phone/TV-specific layouts/focus
  ui-common/           Only proven portable visual primitives
```

**State and business rules stay shared.** Device-specific layouts, media surfaces, and focus are intentionally specialized; no separate request/downloader/metadata feature forks. Use React Native `.native.tsx` and web `.web.tsx` entries when appropriate. Evaluate Tamagui/React Native Web only against actual low-end-TV navigation, list memory, Web bundle size, and accessibility tests, rather than adopting a runtime/UI library purely to claim 100% JSX reuse.[^tamagui-bench]

The platform boundary remains typed and independent of the implementation:

```ts
// Conceptual, unimplemented interface; signatures may change during POC.
interface ClientPlatform {
  kind: 'web' | 'windows' | 'android' | 'android-tv';
  discoverServers?(): Promise<DiscoveredServer[]>;
  scanQrCode?(): Promise<string>;
  secureStore: CredentialStore;
  keepScreenAwake?(enabled: boolean): Promise<void>;
  player: PlaybackEngine; // Media3, Windows native, or HTML/Shaka
}
```

### Android TV qualification

Use `react-native-tvos`'s native focus events and `TVFocusGuideView`, not DOM spatial navigation transplanted into RN. Build a real Leanback-launchable APK with TV banner, no required touchscreen, remote/Back handling, focus restoration, language/track picker and large-grid virtualization; measure D-pad-to-frame latency on physical TVs. Verify hardware decoder name/profile, HDR output, bitstream audio to an actual receiver, ASS/bitmap subtitle treatment, Bluetooth route changes, process/activity recreation and offline recovery. Consider [`@shopify/flash-list` v2](https://shopify.engineering/flashlist-v2) for long catalogs **after device qualification**; its published blank-area improvements are upstream app/benchmark measurements, not our own.[^rn-tvos][^flashlist-v2]

`react-native-tvos` 0.87.1-1 is a stable fork release; the 0.88 branch was still prerelease on this review date. Do not blindly upgrade TV builds to a newer unqualified RN core/Expo combination. Underlying platform bugs and driver behavior remain support-matrix responsibilities.[^rn-tvos-releases][^rn-087]

### Performance-first client design

**Platform priority order:** (1) direct playback through a **verified hardware decoder** and correct output surface, (2) exact HDR/color/refresh/audio/subtitle behavior, (3) battery/power and CPU/GPU/memory/VRAM, (4) time to first frame/seek and buffer health, and (5) React UI responsiveness. Optimize all, but never claim player performance from a bundle-size benchmark alone.

Android's own [Media3 guidance](https://developer.android.com/media/media3/exoplayer/battery-consumption) reports `TextureView` can raise device playback power **up to 30% on some devices** compared with `SurfaceView`; thus default to **`SurfaceView`**, test overlay behavior, and never hard-code `TextureView` to simplify animations. Enable TV tunneling and music/audio offload only for devices/routes where they improve **measured** performance; the same docs warn they can be unreliable or remove media effects.[^media3-battery][^media3-track]

**Native media module owns lifecycle:** `Media3/ExoPlayer`, decoder selection, `MediaSessionService`, audio focus, keep-screen-awake, lossless/pass-through qualification, background audio, offload, buffering and playback diagnostics. React Native observes coarse playback state/control events only; never ship video frames across JS, JNI or Tauri IPC. Full HDR, Dolby Vision profiles and Dolby/DTS bitstreams are device/receiver/OS dependent and require explicit output-device tests.[^media3]

**Windows:** Tauri is still useful for the unified DOM UI, but its WebView2 video is **not** the production compatibility assumption. Prototype native libmpv + D3D11VA rendering or another native engine with a GPU-backed video surface; qualify 4K/10-bit/HDR, subtitle fidelity, audio routes, fullscreen/overlay DPI, GPU transfers, and binary licensing. An early-stage [Tauri native video plugin](https://github.com/get-air/tauri-video-plugin) claims Media3 for Android and GStreamer/D3D11 textures for Windows; test as an alternative, **not as independent evidence of shipping performance**. If native composition fails, use an explicitly supported alternate native window/renderer or documented server fallback.[^mpv][^mpv-license][^tauri-native-video]

**Server hardware scheduling is equally important:** rank compatible original → range direct play → remux/stream copy → audio-only conversion → qualified GPU video transcode → bounded CPU fallback. Hardware encoder selection depends on real codecs, quality requirements, zero-copy availability, watt-hours, transcoding speed, thermal limits and concurrent sessions. Restrict background artwork/scans while active streams are near capacity; never let a single client force the server to burn-in subtitles if a native renderer can handle them. See the full [client performance architecture](docs/CLIENT_PERFORMANCE_ARCHITECTURE.md) and [benchmark matrix](docs/BENCHMARKING.md).

## System architecture

```mermaid
flowchart TB
  Shared[Shared TS: SDK / domain / features / tokens / PlaybackEngine]
  Shared --> Web[Web React DOM / HTML + Shaka]
  Shared --> Win[Windows Tauri React DOM + native GPU player]
  Shared --> Phone[Android React Native / Media3 SurfaceView]
  Shared --> TV[Android TV React Native TV / Media3 SurfaceView]
  Web --> Edge[Self-hosted HTTPS or LAN entry point]
  Win --> Edge
  Phone --> Edge
  TV --> Edge
  Edge --> API[Rust API, pairing, authorization and playback planning]
  API --> PG[(PostgreSQL)]
  API --> Read[Authorized original Range / HLS delivery]
  Read --> Library[(Media library)]
  Read --> Cache[(Derived media cache)]
  PG --> Workers[Rust background workers]
  Workers --> Probe[ffprobe / FFmpeg + qualified HW encoders]
  Probe --> Library
  Probe --> Cache
  Workers --> Providers[Metadata adapters]
  Workers --> Indexers[Indexer adapters / optional Prowlarr]
  Workers --> SAB[SABnzbd]
  SAB --> Downloads[(Completed downloads)]
  Downloads --> Import[Validated importer]
  Import --> Library
  Import --> PG
```

### Modular Rust core

Start with a modular monolith and a shared Rust workspace. Modules cover identity, authorization, catalog, metadata, acquisition, imports, playback planning, music, progress synchronization, jobs, and administration.

Media-plane streaming must not be blocked by catalog transactions or encoder worker scheduling; cap CPU and connection pools independently so a large scan cannot starve active sessions. Avoid adding Redis or an external queue before PostgreSQL leases have been profiled.

Run the same server artifact in different modes:

| Mode | Responsibility |
| --- | --- |
| `serve` | HTTP API, authorization, playback-session control, event delivery, and authorized file/segment streaming. |
| `worker` | Scanning, metadata refresh, acquisition reconciliation, import, thumbnails, and supervised media processing. |
| `migrate` | One-shot, serialized schema migrations. |
| Administrative commands | Bootstrap access, diagnostics, reconciliation, and recovery operations. |

Initially, one worker process can manage multiple bounded queues. Later, separate import and transcode workers without splitting the domain into network microservices. Give each mode only the database, filesystem, and network permissions it needs.

### Durable jobs, not an in-memory queue

Use PostgreSQL job rows with short transactional claims, lease expiry, heartbeat, attempt count, scheduled retry, and an idempotency key. Claim work using `FOR UPDATE SKIP LOCKED`, commit the lease, and perform slow work outside the transaction. PostgreSQL explicitly identifies queue-like consumers as a use case for skipping locked rows.[^pg-queue]

Assume **at-least-once execution**, not exactly-once execution. An import, notification, or acquisition must remain safe when retried after a crash. Use unique constraints, transactional state transitions, and an outbox for events. `LISTEN/NOTIFY` can wake workers, but persistent rows and reconciliation remain authoritative.[^pg-notify]

Separate interactive playback capacity from scans, artwork generation, and bulk metadata refresh. Never hold an HTTP request or database transaction open while waiting for a provider or encoder.

## Self-hosted server discovery and pairing

**There is no preconfigured or vendor-hosted media server.** Every client can add, switch between, rename, test, and forget **one or more user-owned server installations**. A client can always reach its settings and server chooser while disconnected. Browsing and pairing must not require access to any third-party service.

### Choose and publish server addresses

The administrator configures a **canonical public HTTPS URL** (`https://media.example.net`), and optionally one or more **LAN URLs** (`https://media.home.arpa` or an HTTPS reverse-proxy address). Do not derive advertised addresses from a Docker bridge IP, the `Host` header, or an untrusted forwarded header. A local HTTP URL can be allowed only under an explicit, warned, LAN-only development mode; require valid TLS for normal sign-in, device enrollment, and remote access.

The administrator UI should show the current effective URLs, local addresses, reverse-proxy/TLS health, and a **Copy URL / Show QR / Test connection** workflow. Support DNS, IP addresses (with valid certificates), custom ports, reverse proxies, and VPN addresses such as Tailscale/WireGuard. VPN use is optional; the product itself needs no central relay, automatic public router port forwarding, or account with this project.

A lightweight unauthenticated endpoint can advertise only safe connection information, for example:

Illustrative well-known response (proposed contract):

```json
{
  "server_id": "stable-public-server-identifier",
  "display_name": "Living Room Server",
  "api_version": "1",
  "pairing_supported": true
}
```

Proposed path: `GET /.well-known/media-platform`. The stable server identifier lets a saved client recognize the **same installation** when switching between LAN and remote URLs; it is **not** a replacement for TLS identity or authentication. Avoid leaking usernames, media titles, local paths, or service secrets here.

### Connection options

| Method | Client behavior | Notes |
| --- | --- | --- |
| **Manual URL** | Enter/paste an HTTPS origin, test the server response, verify identity, then sign in or pair. | Universal fallback, including browsers and TVs; always available. |
| **QR — server address** | Show QR from server admin/settings; Android client scans, opens the proposed server, verifies it, and continues to user sign-in. | A plain address QR does not authorize access or disclose credentials. |
| **QR — pair device** | Authenticated account generates a short-lived, single-use pairing invitation; Android client scans and presents the device for approval. | Scoped token issued **only after** explicit approval. |
| **Local discovery** | Opt-in mDNS/DNS-SD advertisement of a service such as `_mediaplatform._tcp.local.`; clients list discovered servers. | Discovery provides hints, not trust. Docker/NAS, VLAN, mDNS, firewall, and Android permission behavior vary. |
| **TV device code** | TV shows a readable code and optional QR to a server-hosted activation page. User uses phone/desktop to approve the TV device. | No camera, email address, or QR scanner required on the TV. |

Android React Native uses a scoped native camera/QR capability (with permission handling), while Windows may use a browser/webcam or Tauri adapter. For LAN discovery, Rust can advertise via an mDNS/DNS-SD library and Android may require Network Service Discovery and local-network permissions depending on API level and implementation. **Android 17 / API 37** adds local-network access restrictions for applications targeting it; plan an explicit permission/failure UX.[^tauri-qr][^android-nsd][^android-lan-permission]

### Secure initial pairing: two complementary flows

**Phone/Windows — admin-generated invitation:**

1. The administrator completes **local-only first-run bootstrap** and opens **Settings → Devices → Add device** in an authenticated session.
2. The server creates a random, short-lived, single-use invitation linked to that server and the initiating account. The QR contains the configured HTTPS URL and opaque invitation reference, **never administrator credentials, API keys, or permanent device tokens**.
3. The client scans the QR or enters URL/code, checks HTTPS and the server identity, then submits a freshly generated device identifier, display name, and proof-of-possession public key where supported.
4. The trusted web session displays the pending client and a matching verification phrase/code. The user explicitly approves that device and its allowed account/profile. Approval does not automatically confer administrator or restricted-library access.
5. The server issues a limited device session/refresh credential with revocation and rotation support. The client stores it through the selected platform's protected credential adapter; only the browser relies on secure server-session cookies.

**Android TV — device-initiated sign-in (preferred):**

1. TV picks a discovered server or enters its URL. The TV requests a device authorization challenge and displays a short human code, server identity, and a QR pointing at the **selected server's own** activation page.
2. On a phone or browser, the person visits that server, signs in, enters/accepts the code, reviews the TV/device name, and explicitly approves the intended account/profile.
3. The TV polls with specified backoff until the challenge is approved, denied, or expired. The server binds approval to that pending device session; the TV receives a scoped credential and can browse only permitted libraries.

These are **proposed product flows**. Reuse the security properties of OAuth device authorization rather than inventing unbounded, permanent six-digit secrets: rate-limit guesses, enforce a short expiration, invalidate after use, require signed-in consent, and bind approval to a session/device.[^oauth]

### Trust, reconnection, and administration

- **TLS first:** clients verify the hostname and certificate chain. Never globally disable certificate checks for private CA/self-signed installations. Document trusted local CA or HTTPS reverse-proxy setup, and evaluate a deliberate certificate-pinning flow only if it can be implemented securely and maintain rotation/recovery.
- **Do not trust discovery:** mDNS advertisements, QR scans, and manually pasted URLs identify candidate endpoints, not an authenticated server. Show human-readable identity and warnings on server change, identity mismatch, certificate failure, and suspicious redirects.
- **Multiple URLs, one identity:** bind saved LAN and remote addresses to a verified server identity. Prefer reachable LAN routes when explicitly configured and trustworthy; do not silently send credentials to a different origin just because it advertises the same `server_id`.
- **Multi-server management:** save per-server users, artwork caches, playback progress sync, and device credentials independently. Provide `Switch server`, `Change address`, `Forget server`, `Revoke device`, and `Sign out of this server` flows.
- **Security controls:** list connected devices with last seen/IP hints, session revocation, token rotation, pairing history, and server-side pairing disable/allowlists. Provide protected-library PIN/unlock as a separate authorization layer.
- **Windows Tauri networking:** the packaged WebView frontend differs in origin from the self-hosted API; enforce per-origin CORS, CSP `connect-src`/media allowances, stream authorization and credentials. **Android React Native/Media3 networking:** use a separately scoped native client, TLS validation, redirect allowlists, app-private credentials and short-lived playback tokens. Never grant remote pages Tauri privileged IPC or use permissive wildcard credential policy.[^tauri-csp]

**Windows native HTTP security:** prefer WebView `fetch` for app API calls; enable privileged `@tauri-apps/plugin-http` only for a documented need. If required, use plugin **2.7.0+** with an allowlisted request scope and explicitly set `plugins.http.scopeRedirects: true`. This makes the plugin re-check the allowed destination on **every redirect**; the release notes warn that without it, redirects may access localhost, other internal services or cloud metadata endpoints. Test 302/307/308 redirect chains, DNS rebinding and blocked origins. This protection does not replace server-side SSRF checks.[^tauri-http-redirect]

**Native-command isolation:** Tauri 2.11.1 fixed remote-origin IPC ACL bypass and origin confusion; use tested security-fixed 2.12.x, no remote-origin capabilities, strict local-navigation policy, deny-by-default command permissions, and external-system-browser navigation for untrusted URLs. A server's HTTPS origin is **data and API**, not a trusted Tauri application frontend.[^tauri-211][^tauri-212]


### Self-hosted connection acceptance tests

Acceptance requires pairing without a central service; successful connection by LAN URL, reverse-proxy HTTPS URL, VPN URL, QR, and TV code; valid-certificate enforcement; offline settings/server chooser; and recovery after LAN address changes. Include tests for expired/replayed invitations, stolen/guessed codes, changed certificates, forged DNS-SD responses, cross-server token reuse, pairing while restricted profiles are selected, and revoked devices attempting to stream.

## Playback architecture

### Recommendation: shared playback decisions, **native playback engines where they matter**

**Decision (October 2026): Android and Android TV are native Media3/ExoPlayer clients hosted by React Native, not Tauri WebView-first clients. Windows is Tauri React DOM with a native GPU player qualification gate; Web uses HTML media/Shaka.** One TypeScript `PlaybackEngine` contract carries common controls/capabilities, but the implementations and decoded-video surfaces are platform-specific.[^rn-tvos-releases][^media3-battery][^mpv]

The contract covers load/play/pause/seek, selected tracks/subtitles, output audio route, runtime buffering/failure events, media session lifecycle, codec and display capabilities, and privacy-safe diagnostics. The server still owns authenticated `PlaybackPlan` authorization and delivery selection. **Never** move decoded frames through React state, Tauri IPC, JNI byte arrays, canvas or WebSockets.

A native renderer is **not** a universal-compatibility promise: report whether a given codec/profile/bit-depth and current display/receiver route really support hardware decode, tone mapping, lossless audio, subtitle rendering and current bitrate. The server must preserve direct play when possible and produce the least expensive documented fallback otherwise. See [detailed performance research and POC gates](docs/CLIENT_PERFORMANCE_ARCHITECTURE.md).

### Playback decision order

1. **Choose an existing compatible version.** A smaller stored version may avoid a transcode for a bandwidth-limited device.
2. **Direct play.** Serve original bytes with HTTP range support when the complete media path is compatible.
3. **Remux.** Change the container or segment packaging without re-encoding compatible streams.
4. **Audio-only conversion.** Copy video and convert unsupported audio, with an explicit downmix policy when needed.
5. **Video conversion.** Re-encode only for actual incompatibility, insufficient bandwidth, required resizing/tone mapping, or subtitle burn-in.

Evaluate these paths as a costed decision, not just a file-extension lookup. A compatible codec at an unsustainable bitrate still needs a smaller version or conversion; changing the container does not solve that problem.

The server should return a structured, authenticated `PlaybackPlan` instead of relying on repeated player errors to choose a path. An **illustrative proposed response** (not implemented) is:

```json
{
  "session_id": "opaque-session-id",
  "mode": "audio-transcode",
  "delivery": "hls-fmp4",
  "reason_codes": ["AUDIO_CODEC_UNSUPPORTED"],
  "video": { "source_codec": "hevc", "output_codec": "copy", "hdr_mode": "preserve" },
  "audio": { "source_codec": "truehd", "output_codec": "aac", "channels": 2 },
  "subtitles": { "source_format": "ass", "handling": "external", "selected_track": null },
  "expires_at": "2026-10-11T20:00:00Z",
  "media_url": "https://server.example/api/v1/playback/sessions/opaque-session-id/manifest"
}
```

The plan must carry only **actual selected values**, not pipe-separated alternatives. A real endpoint must issue a short-lived authorized media URL, protect child HLS resources, support atomic cancellation and expose a stable machine-readable reason code for user diagnostics. A `copy` stream can still require a compatible HLS container/profile; output codecs must be negotiated against the target client and the full track graph.


Return structured reasons such as `AUDIO_CODEC_UNSUPPORTED`, `BITRATE_LIMIT`, `HDR_OUTPUT_UNAVAILABLE`, or `SUBTITLE_BURN_IN_REQUIRED`. The player should display source/output formats, selected tracks, HDR treatment, and whether decoding is hardware-assisted when that information is available.

### Capability negotiation

Clients report engine/version, containers, codec profiles and levels, resolution, frame rate, bit depth, audio channel limits, current output route, HDR capabilities, subtitle renderers, and configured quality limits. Re-evaluate after significant display or audio-route changes.

For browsers, combine feature detection with Media Capabilities results for support, smoothness, and power efficiency. `MediaCapabilities.decodingInfo()` may depend on video size, frame rate, codec level, transfer, and output route, and must not be treated as an unconditional codec whitelist. Treat these as capability signals rather than guaranteed playback success; add a tested-device profile and bounded runtime fallback.[^media-capabilities]

Probe source files asynchronously with ffprobe, persist results against file identity, and invalidate them when the file changes. An uncertain capability must not trigger an infinite retry loop. Preserve position and track choices through a fallback, then record the final reason.

### Engine implementations and media output

**Web/PWA — HTML media and Shaka.** Use `<video>`/`<audio>` for compatible original file streams via HTTP Range. Shaka Player handles HLS/fMP4 renditions and adaptive switching; it does **not** decode unsupported codecs. Combine `MediaCapabilities.decodingInfo()` hints, MSE checks and actual file tests to select a verified plan. On the web, count dropped frames with `getVideoPlaybackQuality()` where supported.[^shaka][^media-capabilities][^mse][^web-video-quality]

**Windows — Tauri WebView2 UI + native media renderer.** A native D3D11-capable engine (libmpv is a candidate) must be prototyped in phase zero and becomes the default for **qualified** device/media classes. The native video surface is separate from React controls and cannot pump decoded pixels across JS/Tauri IPC. Test GPU zero-copy vs readback, 4K 10-bit HDR, monitor switching, fullscreen, z-order/overlay, subtitles, HDMI/receiver routes, seek, memory and licensing. The standard HTML/Shaka player remains the compatible-file fallback; no assumption that Tauri itself adds codec capabilities. Evaluate the emerging Tauri native-video/GStreamer plugin only against the same quality/energy criteria and security audit.[^mpv][^mpv-embedding][^tauri-native-video]

**Android/Android TV — Media3/ExoPlayer on `SurfaceView`.** Use React Native New Architecture and a thin Kotlin module or qualified media-library adapter. `MediaCodec` hardware decoding, frame presentation, MediaSession/background playback, picture-in-picture, audio focus, supported decoder/HDR enumeration, audio output and native progress events belong to the player, **not the JS UI thread**. Prefer native `SurfaceView`, with `TextureView` only for a measured exceptional layout requirement; video tunneling and audio offload are qualified opt-ins. Native codec and display support—not `react-native-video` version—determines playback success. `react-native-video` v7 remained beta, while Expo SDK versions must match their RN TV forks.[^media3][^media3-battery][^media3-surface][^rn-video-v7]

**Android TV controls.** Use `react-native-tvos` native remote focus and `TVFocusGuideView` with touch-free pairing and stable focus restoration. Device-specific player controls are acceptable; share the user-facing feature behavior and tokens, not HTML elements. Verify input repeat rate, seek precision, subtitle/audio selection, remote Back, lifecycle and music media buttons on physical TVs.[^rn-tvos]

**Hardware efficiency:** direct hardware-decoded file playback is preferred over remote transcode; subtitle rendering should remain client-side when fidelity and performance permit. Cache tested decoding profiles per engine/device/display/receiver route with expiration, and replan when HDMI, BT, HDR output, decoder status, or bandwidth changes. Log a clear `SOFTWARE_DECODER_SELECTED`, `HDR_OUTPUT_UNAVAILABLE`, `SURFACE_UNSUPPORTED` or `AUDIO_ROUTE_UNSUPPORTED` reason when needed rather than hiding work. **Google's up-to-30% TextureView power difference is an upstream observation, not a result from this project.**[^media3-battery]



**Engine selection and recovery:** persist tested capability results by `server_id + device_id + playback_engine + engine_version`, bounded by expiration and a test-sample signature. Start with feature detection, then a short real-world probe for uncertain HDR/codec paths. Retry each safe fallback **at most once** per reason, with explicit cancellation and original-position preservation. Do not spam transcoder launches when the client repeatedly fails on the same file.

**Transport and player maturity:** Shaka 5.2 is an established VOD HLS/DASH option. Its experimental Media over QUIC support is not a reason to deploy a new network stack; MSE 2's worker/managed-buffer work is still a W3C Working Draft as of August 2026. Keep both outside the default feature set pending standards support, on-device measurements, and an actual product need.[^shaka-releases][^mse2]

### Subtitles, anime, HDR, and audio

Preserve language tags, forced/default flags, commentary tracks, hearing-impaired labels, timing offsets, and embedded font associations.

For the web, use WebVTT for basic text and evaluate JASSUB/libass for faithful ASS/SSA rendering. JASSUB documents additional browser requirements and recommends cross-origin isolation for multithreading; deploy and test those headers with authenticated assets and login flows.[^jassub]

On Android, supported subtitle input formats do not establish full fidelity for every complex ASS effect. Test animated signs, karaoke, font fallback, and positioning against a reference renderer. For unsupported styled or bitmap subtitles, offer a fidelity-preserving burn-in path with a visible transcode warning. Do not silently flatten styling while claiming identical output.

Preserve HDR when the entire source-to-display path is supported; otherwise use an explicitly tested tone-mapped SDR conversion. Track Dolby Vision profiles and available compatibility layers, not just a generic “HDR” flag. Never promise Dolby Vision, HDR10+, Dolby Atmos, DTS, or lossless passthrough on every device. These are end-to-end qualification items, including the television, receiver, operating system, and connection.[^jellyfin-codecs][^media3]

Use H.264/AAC as the broad-compatibility video/audio fallback, with a suitable container and device-tested profile. Permit HEVC or AV1 output when the selected client and encoder support it and measurements justify the cost. Preserve lossless audio for compatible music playback.

### Packaging and adaptive streaming

Begin with **HLS using fragmented MP4 segments (fMP4/CMAF-compatible packaging)**, while retaining a compatibility packaging path where required. Add DASH only when a tested client or delivery requirement justifies it. FFmpeg provides HLS/DASH muxing capabilities; the project must still implement correct scheduling, manifests, caching, and authorization.[^ffmpeg-formats]

Proposed packaging rules:

- Use aligned keyframes and timestamps across adaptive renditions. **Test six-second target segments as the VOD compatibility starting point** (consistent with Apple HLS guidance), plus 2/4/8-second variants for the supported web/Android device matrix. Require IDR/closed-GOP starts where applicable, proper `EXT-X-INDEPENDENT-SEGMENTS` semantics, aligned rendition timestamps, and muxer-verified fMP4 initialization fragments. Keep keyframes appropriate for seeks and cross-rendition switching; remuxed sources cannot be assumed to have aligned IDR frames.[^hls-authoring]
- Generate one suitable rendition first. Add a small adaptive ladder only when needed; do not launch every available quality level for every viewer. Never advertise unavailable segments or renditions as ready.
- Model just-in-time output honestly: use an appropriate growing playlist while generating, and finalize it when complete. Seeking beyond generated content must start a new generation with correct source-relative timing and resume-position mapping.
- Key cached output by source fingerprint, selected tracks, transform settings, encoder/filter versions, and generation. Publish completed segments atomically, protect active sessions from eviction, and expire abandoned output.

Do not begin with low-latency live-streaming features for an on-demand library. Correct seeks and stable playback are more important than reducing live latency that the product does not yet require.

For **direct-file delivery**, implement RFC 9110 byte-range semantics, content length/ETag, `HEAD`, `206` single and multipart (if advertised), and `416` for unsatisfiable ranges. Test suffix ranges, concurrent seeks, conditional requests, cancellation, and proxy passthrough. Never buffer a multi-gigabyte file into Rust memory. For **adaptive media**, authorize manifests, initialization fragments, segments, alternate audio, subtitles and seek thumbnails; do not cache authenticated restricted assets in a public/shared cache.[^http-range]

For on-demand encoding, favor one **just-in-time rendition** over a full ladder until bandwidth variation warrants ABR. Cache reusable renditions with bounded disk quotas, fair prioritization and eviction locks. Schedule trick-play sprite/storyboard generation outside the critical playback path, and provide chapter/seek previews without frontloading expensive transforms.

### Hardware acceleration and resource management

Provide tested Linux worker profiles for Intel QSV/VA-API, NVIDIA NVENC/NVDEC, and AMD VA-API as applicable. Acceleration is a pipeline property: decoding, filters, subtitle composition, tone mapping, and encoding may have different support and copy costs.[^hardware]

Run a startup diagnostic that exercises a real sample through the requested path. Report driver/device access failures clearly. Use per-device concurrency limits, bounded queues, storage quotas, and priority for active viewers over background optimization. When capacity is exhausted, offer an existing lower-quality version, a controlled wait, or an actionable error rather than exhausting the host.

Do not silently fall back to an unlimited CPU transcode workload. Configure software fallback and maximum resolution explicitly. Benchmark actual hardware before publishing supported concurrent-stream counts.

### Offline playback

Treat **SABnzbd media acquisition on the server** and **a client saving content for offline use** as unrelated operations.

Plan a shared-feature downloads view with pause/resume, title/track selection, integrity checks, Wi-Fi-only preferences, quotas, cleanup, and progress reconciliation. For packaged clients, use **platform-specific storage/download adapters**: native Android/TV app-private/offline storage and Windows Tauri filesystem access where permitted; creating a readable **local playback URL with correct Range semantics** is an explicit implementation and security task. Test this on Windows and Android before promising offline releases. On Android, use the selected **native Media3 download/service adapter** and app-private storage; wire queue persistence, app lifecycle, permissions and offline entitlement into the Kotlin/RN interface. Test encrypted credentials and offline package revocation policies on real devices.[^android-offline]

PWA offline media storage is best effort and a later milestone; platform storage may evict large data and Shaka's offline API alone is not a retention guarantee.[^shaka-offline]

Cache encryption, profile authorization, and offline session expiry require a stated policy. Revoking a remote session cannot retract already exported bytes or immediately contact a disconnected device. Keep protected-library offline downloads disabled by default, and avoid storing sensitive private metadata in ordinary OS media indexes.

## Requests, downloads, and imports

### Native requester and acquisition pipeline

The platform owns its request experience rather than requiring users to visit separate Sonarr/Radarr-style interfaces. Support movie, season, episode, anime, and album requests; configurable approvals; per-profile quotas; quality/language preferences; scheduled searches; future-release monitoring; and availability notifications.

```text
Requested -> Awaiting approval -> Monitoring/searching -> Selected
          -> Submitted -> Downloading -> Post-processing
          -> Validating -> Importing -> Available

Side states: Rejected | Cancelled | Retry scheduled | Needs attention
```

Persist each transition and its reason. Separate a catalog request from a particular release attempt: a failed download should not erase the user's request. Deduplicate requests and acquisition attempts while preserving the list of interested users.

### Sources and optional integrations

Use an indexer abstraction with capability discovery, category mapping, rate limits, search, and release retrieval. Start with **Newznab-compatible Usenet sources** and an optional **Prowlarr adapter**. Prowlarr is an indexer-management integration, not the download engine.[^prowlarr]

SABnzbd is the initial download manager. Torrent acquisition would require a separate downloader and policy implementation; it must not be implied by SABnzbd support.

Offer optional Sonarr, Radarr, and Lidarr bridges for existing installations or migration. Assign **one automation owner per library**: either the platform or a delegated manager. Two applications must not compete to rename, upgrade, or delete the same files.

### Release selection

Rank candidates using an explicit profile: desired edition, video quality, codec, language, subtitle requirements, audio preferences, size/bitrate limits, release group, and upgrade cutoff. Expose the score and rejection reasons.

**Settings → Decisions** manages named profiles, assigned per library or chosen per request. A profile sets priority, target and accepted resolutions, required and preferred languages, a block/avoid/prefer/require choice for each source, codec, dynamic range, audio format and release trait, size per hour, groups, words, season pack handling, a minimum score, a waiting time for better releases and confirmation before download. Custom rules combine conditions on the release name, group, service, traits, size or age to change the score, reject, or ask first. The tester ranks pasted names or the request's last search using the same code as real searches, so a result there is the real result. Upgrade cutoffs are not implemented yet.

Model anime aliases, absolute numbering, multi-episode releases, season packs, and ambiguous numbering separately from conventional season/episode parsing. Low-confidence matches require review. A season pack is not proof that every expected episode was successfully downloaded and imported: each file is matched on its own, files outside the request, duplicates, files for owned episodes and files without a recognizable number are skipped and listed, and the request keeps searching for whatever is still missing. Whole-series requests search each missing season in turn.

**Settings → Naming** sets folder and file templates per library type with a live preview. The built-in layout is the default template. New templates apply to new imports; existing files are not renamed.

Remember failed release attempts and apply bounded retries. Respect release availability and provider throttling instead of repeatedly searching every missing item at a fixed high frequency.

### SABnzbd integration contract

Keep the API key server-side. Support a connection test, category discovery, submission, queue/history reconciliation, progress, pause/resume, cancellation, retry, and failure detail. SABnzbd's API returns `nzo_id` identifiers and distinguishes download and post-processing states. Its **NZB-only key** can enqueue downloads but **cannot** read queue/history: use appropriately scoped administrator-configured credentials for the integration. SABnzbd examples place `apikey` in the query string, so all backend HTTP request URLs, reverse-proxy logs, error telemetry and traces must redact secrets; no client ever calls SABnzbd directly.[^sab]

Persist returned identifiers immediately. After an ambiguous submission timeout, reconcile queue/history before resubmitting: an HTTP timeout does not prove the job was never accepted. Prefer uploading a validated NZB when that avoids handing credential-bearing URLs to another component.

Use separate categories for movies, series, anime, music, and restricted libraries. Poll with backoff and jitter; use authenticated callbacks only as an optimization. Reconcile after restart and accommodate history retention. Never infer success merely because a job disappeared from the queue.

SABnzbd handles downloading, repair, and unpacking. The platform handles identity, import validation, organization, catalog publication, and user notification.

### Safe imports

Import only after confirmed completion and file validation. Check actual media streams, expected size and duration, selected release identity, episode coverage, allowed paths, destination capacity, and the presence of samples or non-media files.

Use a staging area and an import journal. Prefer an atomic rename on the same filesystem, or a permitted hardlink/reflink strategy; otherwise copy to a temporary destination, verify, and atomically publish the destination file. Filesystem changes and database changes are not one transaction, so reconciliation must repair interrupted states.

Never delete the source or an existing good version before the replacement is validated and durably published. Reject path traversal and unsafe symlink traversal. Quarantine mismatches for review. Publish “Available” only after the catalog references a usable file.

Mount a **common parent data directory** into SABnzbd and the importer when they operate on the same host. Preserve consistent internal paths and ownership. Hardlinks and atomic moves require compatible filesystem semantics; separate mounts, NAS protocols, and remote storage must be tested rather than assumed.

## Metadata and extension architecture

### Provider-independent identity

Use internal IDs as primary identities. Store external identifiers as namespaced references such as provider, entity type, and external ID. A movie ID, series ID, episode ID, and music recording ID must not share an untyped identifier namespace.

Preserve field provenance, language, fetch time, confidence, attribution requirements, and administrator overrides. Provider refreshes must not overwrite locked fields. Prefer explicit mappings over title-only guesses, and keep a reversible merge/unmerge history.

| Provider family | Intended role | Integration requirement |
| --- | --- | --- |
| TMDB | General movie/TV metadata, people, and artwork | Attribution, applicable API license, and content-use restrictions. |
| TheTVDB | Series metadata and episode-order information | API terms, attribution, access tier and **explicit ban on its data/images used with pornographic content**. |
| AniDB | Anime identifiers, relations, and episode information | Validate registration, allowed API use, throttling, and mapping behavior before implementation. |
| MyAnimeList | Anime discovery, catalog enrichment, and optional list synchronization | Validate the official API contract, authentication, scopes, and terms before implementation. |
| AniList (optional) | Anime identifiers, discovery, alternate names and list synchronization | Separate GraphQL adapter with dynamic rate-limit handling and administrator-controlled use; not the catalog ID of record.[^anilist-rates] |
| MusicBrainz | Artist, release-group, release, and recording identities | Meaningful client identification, rate limiting, and applicable service terms. |
| Local metadata | NFO, embedded tags, sidecar artwork, and user edits | First-class fallback; documented import/export schema and precedence. |
| Restricted-library providers | Metadata for separately protected collections | Explicitly opted-in providers whose terms permit the intended use; local-only by default. |

TMDB requires attribution for its non-commercial API use and distinguishes commercial licensing. **TheTVDB also explicitly forbids connecting its data/images with pornographic content** and sets its own attribution and use requirements; do not assume providers are interchangeable or unrestricted for local deployment.[^tmdb][^tvdb]

MusicBrainz's public API documents a meaningful User-Agent and a maximum of one request per second per client application. Coordinate limits across workers and cache permitted results. AniList currently documents ordinary 90-requests/minute limits and a potentially temporary lower 30/minute cap: inspect provider response headers and respect `Retry-After` rather than assuming a permanent quota.[^musicbrainz][^anilist-rates]

**Research limitation:** the AniDB HTTP API page and MyAnimeList API reference could not be retrieved during this review. Their integrations remain planned, but no precise current quotas, authentication details, or endpoint guarantees are asserted here. Verify these against their official documentation during the provider prototypes.[^unverified-anime]

### Provider contract

```text
MetadataProvider
  manifest()                         -> identity, version, capabilities, terms
  search(query, locale, media_kind)   -> candidates with confidence/provenance
  fetch(provider_entity_id, locale)  -> typed metadata patch
  artwork(provider_entity_id)        -> attributed asset references
  external_ids(provider_entity_id)   -> namespaced identity mappings
  episode_orders(provider_entity_id) -> supported order mappings, or unsupported
  health()                           -> authentication/rate-limit status
```

Capabilities are explicit and optional. A provider that enriches anime series does not automatically provide precise episode/file matching, and an artwork provider need not implement catalog search.

Use configurable per-library provider precedence and per-field merge rules. Cache according to provider terms, honor throttling and `Retry-After`, use circuit breakers, and preserve existing metadata during outages. Sanitize third-party text and treat artwork, fonts, and URLs as untrusted inputs.

Represent anime and TV order mappings as potentially many-to-many: combined episodes, split episodes, alternate orders, and specials do not always fit a single `season + episode` pair. Keep source and display order independently selectable.

### Extension lifecycle

Start with compiled Rust adapters behind stable internal interfaces. This minimizes initial packaging and compatibility risk.

Later add versioned out-of-process or WASI-based extensions with declared capabilities, time/memory limits, allowed destinations, per-provider credentials, and no default access to the database or media roots. A plugin manifest is not a sandbox by itself; enforce permissions at the host boundary.

Apply the same extension pattern to downloaders, indexers, notifications, subtitles, scrobbling, and storage. Publish contract tests and compatibility ranges before offering a public plugin registry.

## Music

Music is a first-class domain, not video playback with the picture hidden.

Distinguish artists, release groups, album editions, discs, tracks, and recordings. Support multiple artist credits, compilation album artists, classical composer/performer relationships, embedded artwork, and locally maintained tags. Retain originals and avoid transcoding already-lossy files unnecessarily.

Provide queue persistence, repeat/shuffle, favorites, smart playlists, album-oriented navigation, sleep timers, and non-destructive loudness normalization. Preserve album continuity when applying normalization. Add local timed/untimed lyrics first; external lyrics require their own provider terms.

Prioritize **qualified gapless playback on Android Media3 and independently on Web/Windows**, tested against continuous-album fixtures. Two adjacent HTML audio elements do not guarantee gapless output; test native player gapless, sink/audio-offload compatibility and sample-perfect transition where supported. Treat crossfade as optional and separately configurable.

Support direct lossless playback on compatible clients and a selected lossy profile for limited bandwidth. Use the browser Media Session API on web/Windows where appropriate. **Android/TV background music is a baseline requirement of the React Native Media3 app**, implemented using Android `MediaSessionService` / `MediaLibraryService` and an optional device-qualified audio-offload path; it is **not a Tauri plugin or WebView workaround**. Test notification permission, process death, BT/headset, locked screens, TV remote media buttons, audio focus and gapless transitions.[^android-background][^media3-track]

Add an **OpenSubsonic compatibility API** after core music playback stabilizes, allowing compatible third-party clients to use the library. Publish the supported endpoints/extensions and require scoped application credentials rather than encouraging users to expose their main account password to legacy clients.[^opensubsonic]

Optional scrobbling and external list synchronization must require user consent, provide disconnect/delete controls, and never include restricted-library activity by default.

## Protected libraries and privacy

A hidden menu is not an authorization boundary. Protected adult libraries must be a separately enforced policy domain, disabled by default and available only to explicitly authorized adult accounts/profiles.

### Two separate controls

**Authorization** determines whether the account and active profile may access a library at all. **Unlock protection** is an additional, short-lived step, using a PIN or stronger reauthentication, for someone already authorized. A child profile cannot gain access merely by knowing an adult's PIN.

Keep unlock state bound to the account, profile, device, and session. Relock on profile switch, logout, explicit hide, configurable inactivity, and application backgrounding according to platform policy. An explicit hide action must stop protected playback and clear the current protected view, not leave sensitive audio running.

Store local-password and PIN verifiers with Argon2id, using per-secret salts and calibrated memory/time costs. Enforce account/device-aware throttling, escalating delays, and recovery controls. A short PIN has limited entropy: it is not a replacement for account authentication, disk encryption, or any legally required age-assurance process.[^password-storage]

### Hide means absence from every ordinary surface

While locked or unauthorized, exclude protected content from navigation, search, autocomplete, counts, recommendations, recent activity, continue-watching rows, notifications, artwork, thumbnails, subtitle/font endpoints, public integrations, event streams, and diagnostics visible to other users.

Apply authorization to every object and asset request, including original files, manifests, segments, downloads, and cached images. Use generic unavailable responses where appropriate to avoid revealing whether a protected item exists. Include the effective policy in authorization/cache decisions; do not rely on unguessable IDs.[^authorization]

Use authenticated, private artwork delivery. Do not persist protected responses in the PWA cache or shared browser caches. Clear in-memory queries, cached artwork references, native recent-task previews where supported, and operating-system now-playing metadata when hiding or relocking. Keep general service metrics free of titles and sensitive path names.

Disable casting, DLNA publication, external scrobbling, webhooks containing titles, and offline downloads for protected libraries by default. Enabling any of them requires a separately reviewed policy and clear disclosure of data leaving the protected interface.

A PIN does not protect against the server administrator, filesystem access, a compromised device, or copies already exported. Document those threat-model boundaries rather than implying complete secrecy.

### Provider and distribution restrictions

TMDB **and TheTVDB** publish restrictions against using their data/images with pornographic content. Therefore, do not route protected adult-library metadata through ordinary TMDB or TheTVDB pipelines. Default to local-only metadata and separately approved providers, and review whether the broader product integration is permitted; technical separation alone does not establish licensing permission.[^tmdb][^tvdb]

Initial Android distribution is **direct, signed APK sideloading and GitHub Releases**; application-store review and store-specific content-policy work are **out of scope**. This does not waive applicable law, provider terms, age restrictions, privacy duties, or requirements for securely protecting restricted content.

## Security

Design for an untrusted network, malicious media files, compromised credentials, unsafe provider responses, and accidental exposure from shared devices.

### Identity and sessions

Provide local-only initial administrator bootstrap, individual accounts, profile restrictions, per-server device inventory, and revocation. Pair clients explicitly using the [self-hosted connection flow](#self-hosted-server-discovery-and-pairing). Optional passkeys/OIDC may be added with established libraries; PKCE applies to appropriate OAuth flows. The TV device-code flow must require an authenticated person to review the actual pending device. None of this depends on vendor-hosted identity services.[^oauth]

Use secure, HttpOnly **web** session cookies with appropriate SameSite behavior and CSRF protection. Packaged Tauri clients use a typed platform credential-store adapter and scoped, revocable device sessions (with OS-backed storage where supported), not reusable administrator API keys. Separately authorize ordinary viewing, administrator actions, device pairing, and protected-library access. Do not place permanent credentials in a QR code, playback URL, or frontend bundle.

Where a player cannot send the usual authorization headers, issue narrowly scoped, short-lived playback tickets bound to a server-side session. Authorize original files and every subordinate asset; locking/revoking a session must stop future access, subject to bytes already buffered. Prevent tickets from appearing in logs, analytics, or referrer headers.

### Tauri IPC and self-hosted-network boundaries

The shipped app shell is a *privileged local frontend* while the user-supplied media server and third-party metadata sites are *remote/untrusted data sources*. Do not elevate a server merely because it was paired. Tauri 2.11.1 addressed both remote-origin IPC access-control problems and spoofed local-origin detection; release from a security-fixed **2.12.x** line, and do not grant `remote` Tauri capabilities to the media-server origin.[^tauri-211]

A redirect from a trusted server to `localhost`, another user's LAN host, or a cloud metadata endpoint must never become an unrestricted privileged HTTP fetch. Disable plugin-http until needed; when used enable `scopeRedirects: true` and a destination allowlist. Keep CSP restrictive, disallow remote page navigation in the privileged webview, and avoid universal `shell`, filesystem or arbitrary HTTP commands. See the [full threat model](docs/SECURITY_MODEL.md).[^tauri-http-redirect][^tauri-csp]

### Service and processing boundaries

Run application containers as non-root, use read-only root filesystems, drop unnecessary capabilities, and avoid Docker-socket access. The API should normally have read-only media access; only designated importer workers may modify managed libraries.

Supervise FFmpeg/ffprobe as separate processes with bounded concurrency, execution limits, restricted protocols, cancellation, and resource controls. Invoke argument arrays, not interpolated shell commands. Rust does not remove vulnerabilities in native decoders, parsers, fonts, or imported libraries.

Treat provider URLs, NZB sources, artwork, subtitles, and plugin endpoints as SSRF inputs. Validate schemes and destinations, revalidate redirects/resolution, block unintended local/cloud-metadata access, and permit private integration destinations only through explicit administrator configuration.

Keep secrets out of frontend bundles, Git, URLs, and routine logs. Encrypt stored integration credentials with a server key outside the database, and define rotation/recovery procedures. Redact request parameters and private titles from exported diagnostics.

Dependency scanning, fuzzing of filename/metadata parsers, security regression tests, and a documented vulnerability-reporting process are release requirements, not optional later cleanup.

## Database and API contracts

### Data model

| Domain | Principal records |
| --- | --- |
| Identity | Accounts, profiles, per-server device credentials, sessions, pairing invitations/challenges, grants, unlock sessions, audit events. |
| Catalog | Libraries, works, editions, series, seasons, episodes, relationships, external IDs, localized metadata. |
| Files | Media files, streams, file-to-episode mappings, fingerprints, paths, attachments, derived artifacts. |
| Music | Artists, credits, release groups, releases, discs, tracks, recordings, playlists, queues. |
| Acquisition | Requests, approvals, quality profiles, candidates, acquisition attempts, downloader jobs, import journals. |
| Playback | Playback sessions, negotiated plans, progress events, selected tracks, offline packages. |
| Operations | Durable jobs, leases, outbox events, provider cache records, health state. |

Store media bytes on the filesystem, not in PostgreSQL. Keep derived data rebuildable and separate from irreplaceable user state. Maintain foreign keys, uniqueness constraints, timestamps, and explicit schema migrations.

Use PostgreSQL full-text search, normalized aliases, and `pg_trgm` for an initial search implementation. Trigram indexes provide similarity-search building blocks; multilingual and CJK/anime-title behavior still need a representative corpus and tailored tokenization/aliases.[^pg-search]

Every query path must enforce library/profile policy, including search suggestions and aggregate counts. Consider row-level security as defense in depth, but never assume it protects queries executed as a bypassing owner/superuser. Runtime roles must not own the database.

### Proposed API surface

```http
GET    /.well-known/media-platform
GET    /api/v1/server/capabilities
GET    /api/v1/server/connection-options
POST   /api/v1/devices/pairing-invitations
POST   /api/v1/devices/pairing-attempts
POST   /api/v1/devices/pairing-attempts/{id}/approve
POST   /api/v1/auth/device/start
POST   /api/v1/auth/device/poll
POST   /api/v1/auth/device/approve
GET    /api/v1/devices
DELETE /api/v1/devices/{device_id}
GET    /api/v1/libraries
GET    /api/v1/items?query=...
GET    /api/v1/items/{item_id}
POST   /api/v1/requests
GET    /api/v1/requests/{request_id}
POST   /api/v1/playback/plans
POST   /api/v1/playback/sessions
POST   /api/v1/playback/sessions/{session_id}/progress
DELETE /api/v1/playback/sessions/{session_id}
POST   /api/v1/protected/unlock
POST   /api/v1/protected/lock
POST   /api/v1/offline/packages
GET    /api/v1/events
GET    /health/live
GET    /health/ready
```

These paths are **proposed** contracts, not existing endpoints. Pairing creation and device approval require explicit authorization; device polling is challenge-bound and rate-limited; the well-known endpoint is intentionally minimal. Publish schemas, pagination, stable errors, idempotency, consent and expiry behavior, and a client/server version-compatibility policy before release.

Playback planning and session creation must each authorize the requested item; an old plan cannot bypass a later policy change. A plan should identify selected source/tracks, delivery mode, reasons, and estimated output characteristics. Return usable playback URLs only with an authorized session.

Use monotonic event sequence numbers per playback session and server-recorded revisions for progress synchronization. Do not resolve every conflict by taking the largest timestamp: that breaks rewatches, deliberate seeking, and offline use. Keep “mark watched/unwatched” as an explicit operation.

For server-sent events, authorize subscriptions and events, support resumable sequence IDs, and fall back to refetching when retained history is insufficient. Never broadcast another user's requests or protected activity on a common unfiltered channel.

## Deployment and operations

### Default deployment

Target **Linux Docker Compose** for the server stack. Package the web application separately from the Rust image; serve compiled assets and reverse-proxy API/media routes on one origin. All packaged React/Tauri clients connect to the **configured self-hosted server URL**, using the same API and authenticated media entry point. They are not compiled with a fixed server hostname.

The base stack consists of PostgreSQL, a one-shot migrator, the API, a worker, and the web/proxy container. SABnzbd and Prowlarr may run separately or in optional integration Compose files. Neither is required to browse an existing library.

The web/proxy container must preserve Range requests, streaming responses, media content types, event-stream behavior, and authentication headers/cookies. Configure known web and packaged-app origins correctly for CORS; include manifest/segment/subtitle requests in playback authorization. Keep database and downloader management ports off the public interface. The administrator supplies public/LAN server URLs via the setup UI or deployment config and chooses HTTPS reverse proxy, LAN-only access, or private VPN routing. Do not enable automatic router port forwarding or invent a hosted relay.

### Reference Compose contract

> **Not a runnable distribution yet.** This blueprint requires the proposed Dockerfiles, CLI, proxy configuration, database role-initialization script, and secret files. It defines the intended deployment, without pretending that images or implementation files have already been published.

<details>
<summary>Proposed <code>compose.yaml</code></summary>

```yaml
name: media-platform

x-runtime: &runtime
  build:
    context: .
    dockerfile: deploy/Dockerfile.server
  image: media-platform-server:dev
  init: true
  user: "${MEDIA_UID:-1000}:${MEDIA_GID:-1000}"
  read_only: true
  cap_drop: [ALL]
  security_opt: ["no-new-privileges:true"]
  tmpfs:
    - /tmp:size=128m,nosuid
  environment:
    MEDIA_DATABASE_HOST: db
    MEDIA_DATABASE_NAME: media
    MEDIA_DATABASE_USER: media_app
    MEDIA_DATABASE_PASSWORD_FILE: /run/secrets/app_db_password
    MEDIA_MASTER_KEY_FILE: /run/secrets/master_key
    MEDIA_LISTEN: 0.0.0.0:43990
    MEDIA_DATA_ROOT: /data
    # Proposed URLs for QR/device-code links; configure via .env.
    MEDIA_PUBLIC_BASE_URL: ${MEDIA_PUBLIC_BASE_URL:?Set an HTTPS server URL}
    MEDIA_LAN_BASE_URLS: ${MEDIA_LAN_BASE_URLS:-}
  secrets:
    - app_db_password
    - master_key

services:
  db:
    image: postgres:18
    restart: unless-stopped
    environment:
      POSTGRES_DB: media
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD_FILE: /run/secrets/postgres_password
    secrets:
      - postgres_password
      - app_db_password
      - migrator_db_password
    volumes:
      - postgres-data:/var/lib/postgresql
      - ./deploy/postgres:/docker-entrypoint-initdb.d:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -U postgres -d media"]
      interval: 5s
      timeout: 5s
      retries: 20

  migrate:
    <<: *runtime
    command: ["migrate"]
    restart: "no"
    environment:
      MEDIA_DATABASE_HOST: db
      MEDIA_DATABASE_NAME: media
      MEDIA_DATABASE_USER: media_migrator
      MEDIA_DATABASE_PASSWORD_FILE: /run/secrets/migrator_db_password
    secrets:
      - migrator_db_password
    depends_on:
      db:
        condition: service_healthy

  server:
    <<: *runtime
    command: ["serve"]
    restart: unless-stopped
    volumes:
      - ./data/media:/data/media:ro
      - ./data/cache:/data/cache:ro
      - ./data/artwork:/data/artwork:ro
    depends_on:
      db:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
    healthcheck:
      test: ["CMD", "media-server", "healthcheck"]
      interval: 10s
      timeout: 5s
      retries: 12

  worker:
    <<: *runtime
    command: ["worker"]
    restart: unless-stopped
    volumes:
      - ./data:/data
    depends_on:
      db:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully

  web:
    build:
      context: .
      dockerfile: deploy/Dockerfile.web
    image: media-platform-web:dev
    restart: unless-stopped
    ports:
      - "127.0.0.1:43995:8080"
    depends_on:
      server:
        condition: service_healthy

volumes:
  postgres-data:

secrets:
  postgres_password:
    file: ./secrets/postgres_password
  app_db_password:
    file: ./secrets/app_db_password
  migrator_db_password:
    file: ./secrets/migrator_db_password
  master_key:
    file: ./secrets/master_key
```

</details>

The example `web` port binds to `127.0.0.1` deliberately, so remote clients **cannot connect directly to it**. Put a properly configured HTTPS reverse proxy in front of it (or deliberately configure a protected LAN/VPN-facing listener) and ensure the advertised server URL is reachable from the clients. Set `MEDIA_PUBLIC_BASE_URL` in the deployment `.env` to the real external HTTPS origin before starting; `MEDIA_LAN_BASE_URLS` can hold an optional, validated LAN-address representation defined by the server configuration contract. An example public URL such as `https://media.example.net` is a placeholder, not a provided server.

The database initialization script must create a non-superuser migrator and a non-owner runtime role, establish a dedicated application schema, and grant only necessary privileges. Migrations must set appropriate default privileges for future objects. Initialization scripts run only for a fresh database; upgrades and credential rotation need separate procedures. PostgreSQL 18's official image uses a volume at `/var/lib/postgresql`, unlike the default layout in older image versions.[^postgres-image]

`MEDIA_*_FILE` variables are part of the proposed Rust configuration contract and must be implemented. Compose mounts secret files; it does not make arbitrary applications read them or automatically encrypt the original host files. Provision random secrets, set appropriate host ownership/permissions for the actual container users, exclude secrets from source control, and keep an encrypted recovery copy.[^compose-secrets]

The server image must use `media-server` as its entrypoint and include the health-check subcommand. The web image must implement its unprivileged listener and same-origin proxy itself. Startup health conditions control initial ordering, not runtime recovery; applications must reconnect and handle dependencies becoming unavailable.[^compose-startup]

Use exact tested image versions/digests in releases rather than floating development tags. Provide separate hardware-acceleration overrides that expose only required GPU devices and groups. Never use `privileged: true` as a generic GPU workaround.

### Intended first-run flow

After these implementation artifacts exist, setup should validate configuration, generate secrets, initialize writable directories, launch Compose, and guide the administrator through **local administrator account creation**, published LAN/HTTPS URL selection, certificate/proxy checks, QR/pairing setup, library roots, optional metadata providers, SABnzbd, and a playback diagnostic. The first-run web UI must prominently expose **Server settings → Connection details → Show QR / Add device**.

```bash
# Intended interface after the deployment implementation is available:
./scripts/setup-local.sh

docker compose config --quiet
docker compose up --build -d
docker compose exec server media-server admin bootstrap
```

Bootstrap must use a local, expiring, single-use enrollment process with no shared default administrator password. The setup tool should verify filesystem permissions and free space rather than recommend world-writable directories.

### Reverse proxy and discovery setup

Expose the web/proxy application on the host and publish a tested external origin such as `https://media.example.net`; keep `server` and `db` internal to Compose. A configured `MEDIA_PUBLIC_BASE_URL` (and optional `MEDIA_LAN_BASE_URLS`) is the source of truth for generated connection QR codes and TV activation links. These variable names are **proposed configuration contracts**, not implemented environment variables. Reject URLs with embedded credentials and validate the permitted schemes/hosts.

**mDNS in Docker:** multicast discovery generally does not traverse an ordinary Docker bridge or a routed/VLAN network. Make mDNS opt-in through a separately documented host-network-compatible announcer or existing LAN service-discovery daemon; do **not** force the API container into host networking or privileged mode. Always offer manual URL and QR connection so discovery is never required.

Provide a small admin network-check page: reachability of every configured address, TLS name/trust validity, client-side API handshake, WebSocket/SSE availability as applicable, and a safe device pairing self-test. Display LAN versus remote connection diagnostics without publishing service credentials.

### Storage and recovery

Separate PostgreSQL data, original media, incoming downloads, artwork, and derived transcode caches. Put hot database/cache workloads on suitable storage, but keep cache growth bounded. Cache exhaustion must not fill the database or system partition.

Use filesystem watchers as a hint, with periodic reconciliation for missed events and network filesystems. An unavailable mount must mark a library temporarily unavailable, not trigger mass deletion. Require explicit retention policies for originals, old versions, completed downloads, and trash.

Back up PostgreSQL, configuration, identity/credential keys, local metadata overrides, and any irreplaceable media. Transcode caches can be rebuilt. Use database-consistent backup procedures, encrypted off-host copies, retention limits, and restore drills. Do not treat a live copy of the PostgreSQL data directory as a universally valid backup.

Before upgrades, run compatibility checks and take a tested backup. Use serialized, forward-compatible migrations where possible. Rolling back the application image does not automatically roll back a changed database schema; document the supported recovery path for each release.

### Observability

Expose structured tracing, a protected metrics endpoint, queue depth/age, import failures, disk pressure, provider throttling, playback startup/rebuffer data, and GPU job utilization where available. Keep health endpoints free of secrets and private catalog details.

Distinguish liveness from readiness. A failed metadata provider should not make the entire media library unavailable. Provide a user-triggered, redacted diagnostic bundle and a playback explanation panel rather than requiring routine access to raw logs.

## Repository and development

Proposed monorepo structure (**shared TypeScript product logic; two UI renderers and native media backends**):

```text
apps/
  web/                              Vite React DOM 19.3, static web/PWA
  windows/                          Tauri 2.12 Windows shell, web bundle, GPU player POC
  android/                          React Native 0.87.1/TV fork phone+TV flavors
    android/                        Kotlin Media3 module, permissions, TV launcher config
  server/                           Rust HTTP/catalog/playback/auth service
  worker/                           Rust worker modes and supervised FFmpeg
packages/
  sdk/                              Generated OpenAPI TypeScript client
  contracts/                        Shared PlaybackPlan, formats, reason codes
  domain/                           Pure catalog/request/music/progress logic
  features/                         Headless presentation/use cases, app state
  design-tokens/                    Shared colors/spacing/typography/focus scale
  ui-web/                           DOM shadcn/Tailwind Web+Windows components
  ui-native/                        Native RN phone controls and TV focus components
  ui-common/                        Tested portable cross-renderer components only
  playback-contract/                Engine-neutral TS playback capabilities/control
  playback-web/                     HTML media/Shaka
  playback-windows/                 Tauri/native GPU engine bridge, never frame IPC
  playback-android/                 Media3/SurfaceView/MediaSession integration
  i18n/                             Common translations
crates/
  server/ domain/ database/ jobs/ library/ metadata/
  acquisition/ playback/ security/  Rust bounded modules
migrations/
deploy/                             Dockerfiles, proxy, Compose, database bootstrap
scripts/                            Setup, diagnostics, hardware POCs, signing
native/                             Explicit Windows native playback POC if needed
tests/                              Integration, HIL playback, privacy, pairing, recovery
docs/                               Research, native-client decision, benchmarks, ADRs
.github/workflows/
LICENSE                             Apache License 2.0
```

Web assets are built for browser/Windows. **Android/TV Metro/Hermes builds are separate outputs** and must not import DOM/shadcn UI modules. Use pnpm workspaces with strict per-app peer React versions and dedicated typecheck/transform jobs. Android and Android TV should share one RN codebase with different manifest/build flavors and TV layouts, not separate duplicated media domain logic.



Pin compatible Rust, Node, package-manager, Java, Android SDK/NDK, and Tauri versions. Commit Cargo and JavaScript lockfiles. Keep the Android TV **React Native TV fork, device manifest/flavor and Gradle build configuration** reproducible and independent from shared domain logic; document the physical-device qualification matrix.

The intended contributor workflow should include:

```bash
# Proposed repository commands; scripts/packages must be implemented.
pnpm install --frozen-lockfile
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test

cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --locked
```

Generate the API client from the checked-in schema and fail CI on unexpected changes. Run **one common domain/contract unit suite** plus DOM-specific, React Native-specific, and platform hardware smoke tests. Shared JSX components may have distinct native/DOM test runners. Browser build success does not prove Android TV launch/focus, camera permissions, OS credential storage, or optional native media plugins.

Use architecture decision records for playback engines, metadata merge rules, authentication, storage semantics, and schema changes. Add a contribution guide and private vulnerability-reporting instructions before public releases.

## GitHub Actions and releases

### Build matrix

| Pipeline | Required checks/artifacts |
| --- | --- |
| Shared/frontend validation | Oxlint, Oxfmt, independent TS type-check for **both** Vite and Metro packages, shared headless/contract tests, DOM/native UI tests, accessibility checks and web end-to-end tests. |
| Rust validation | Formatting, Clippy, unit/property tests, SQLx validation, migration tests, and PostgreSQL integration tests. |
| Media validation | Generated/licensed fixtures, planner tests, software-transcode smoke tests, subtitle comparisons, and restart/recovery tests. |
| Windows release | Package Vite React DOM app with Tauri 2; add native-player build/license audit, GPU integration tests, MSI/NSIS, signing, native fallback and per-server endpoint qualification. |
| Android APK releases | Build **React Native/Metro/Hermes** Android phone/tablet and `react-native-tvos` TV flavors with pinned Media3/Kotlin/AGP, signed APKs, native codec/surface/TV manifest smoke tests, SHA-256 checksums and a hardware qualification matrix. |
| Container release | Build server and web images for Linux amd64/arm64, run architecture-specific smoke tests, and publish versioned OCI images. |

Windows x64 and Android `arm64-v8a` are initial native release targets. Additional ABIs, including Windows ARM64 or older Android architectures, require dependency availability and playback qualification; cross-compilation alone is not a support claim.

Tauri documents Windows installer generation and a signed updater mechanism. **Updater signatures and Windows Authenticode signatures are different controls** and require separate configuration and key handling.[^tauri-distribution]

Publish APKs **directly through GitHub Releases or another maintainer-controlled HTTPS endpoint**, with sideloading and clearly documented verified updates. **No app-store release or AAB publishing pipeline is part of the initial scope.** Protect signing keys and document update/rotation; include separate Android TV launch, remote, decoder and lifecycle tests. Android and TV APKs are produced through the **React Native Android Gradle build** with separate TV manifest/flavor configuration, not Tauri Android commands. The TV APK must declare the Leanback launcher/required capabilities and pass remote-only acceptance tests.[^rn-tvos][^android-tv-create]

### Release security

Use pull-request jobs without release credentials. Release from reviewed tags/commits through protected environments, pin third-party actions to full commit SHAs, and grant minimal per-job token permissions. Never execute untrusted pull-request code in a privileged publishing/signing context.[^actions-security]

Publish checksums, software bills of materials, dependency/license notices, and build-provenance attestations for installers, APKs, and images. GitHub's container-publishing guidance includes artifact attestations; configure permissions and verification instructions explicitly. Buildx image publishing should enable **SBOM and provenance attestations**, verify digest pinning and avoid Docker build arguments for secrets: provenance metadata on public repositories can expose build-arg values. Use BuildKit secret mounts instead.[^actions-publishing][^docker-attest]

Use isolated release runners and a controlled signing service or protected signing environment. Retain reproducible build inputs and separate unsigned build reproducibility from timestamped signing. Never embed signing keys or metadata-provider secrets in an image layer or client binary.

Use native architecture runners where practical. Emulation is useful for builds and smoke tests, but neither emulation nor general hosted CI establishes GPU, HDR, passthrough, or physical-TV compatibility. Schedule those tests on a maintained device/hardware lab.

## Quality and performance

### Initial acceptance targets

These are **engineering targets**, not achieved measurements. Before publishing results, specify CPU, GPU, memory, drivers, operating system, database size, storage, client version, codecs, and network conditions.

| Measure | Initial target and test boundary |
| --- | --- |
| Catalog/search API | p95 under 200 ms for warmed, representative queries against a 100,000-item test catalog on the declared reference server. |
| Direct-play startup | p95 under 2 seconds on a stable gigabit LAN with a compatible client and healthy local storage. |
| Direct-play seek | p95 under 1 second on the same fixture/network, excluding deliberately slow storage tests. |
| Transcoded startup | p95 under 8 seconds for a declared 1080p fixture and validated hardware profile; publish 4K results separately. |
| Rebuffering | Under 0.5% of playback time after startup on the controlled baseline, excluding pause/seek operations; also test impaired networks. |
| Recovery | No lost accepted requests after process restart; repeated import execution must not duplicate or corrupt final files. |
| Privacy | No unauthorized protected metadata or media responses across the automated access/leakage matrix. |
| Pairing security | Expired QR/device codes, cross-server tokens, identity mismatches, malformed advertised URLs, and revoked-device stream attempts all fail closed. |
| UI reuse | `contracts`, `sdk`, `domain`, `features`, `design-tokens`, and playback-conformance tests run on every client; DOM/RN presentation is independently qualified for accessibility, navigation and performance. |

Bound memory, job concurrency, event buffers, scan queues, and cache size. Track direct-play rate and transcode reasons before optimizing individual Rust functions. Record seek-to-frame, first-video-frame time, dropped-frame rate, actual decoder name and acceleration status, native surface type, HDR/HDMI audio path, rebuffer ratio, device watts/thermals, transcode realtime factor (`fps / source fps`), encoder quality (offline VMAF v1), and active GPU encoder sessions; never claim hardware acceleration without runtime evidence. Measure client dropped frames and power/thermal behavior separately from server CPU usage.

### Required test corpus

Include H.264, HEVC, and AV1 sources; common containers; SDR/HDR variants; multichannel and unsupported audio; variable frame rates; corrupted/truncated files; unusual timestamps; high-bitrate sources; multiple editions; and Unicode paths.

Add WebVTT, SRT, styled ASS/SSA with embedded fonts, bitmap subtitles, forced tracks, audio descriptions, anime order mismatches, combined episodes, music compilations, and gapless album transitions. Use synthetic titles and access classifications for protected-library tests; explicit imagery is unnecessary.

Test expired playback tickets, cached thumbnails, profile switching, event subscriptions, locked search counts, denied downloads, offline revocation limits, missing NAS mounts, full disks, SABnzbd outages, API throttling, and crashes between every import stage.

Accessibility gates include keyboard-only use, screen-reader semantics, contrast, reduced motion, subtitle controls, touch targets, and TV focus. No essential operation may depend solely on hover or color.

## Research and benchmark documentation

- **[Technical research — October 2026](docs/TECHNICAL_RESEARCH_2026.md):** dated primary sources, peer-reviewed papers, upstream benchmarks, technology maturity decisions, rejected alternatives and revisit triggers.
- **[Benchmark and qualification protocol](docs/BENCHMARKING.md):** reproducible client/server hardware matrix, streaming tests, encoder comparisons, quality methodology, network fault injection, artifact schema, security regression gates and target-to-result reporting rules. **No product benchmark results have been collected yet.**
- **[Architecture decision records](docs/ARCHITECTURE_DECISIONS.md):** core design choices, alternatives and explicit triggers to revisit them. These are proposed ADRs, not claims that code already exists.
- **[Performance-first native client decision](docs/CLIENT_PERFORMANCE_ARCHITECTURE.md):** primary Android `SurfaceView` energy evidence, Windows native playback candidates, exact RN/TV version alignment, shared packages, per-platform engine architecture and hardware-in-the-loop acceptance matrix.
- **[Security and threat model](docs/SECURITY_MODEL.md):** self-hosted pairing/TLS, restricted library leaks, SSRF, privilege boundaries, API keys, secure build distribution, and adversarial release tests.

## Roadmap and additional capabilities

### Delivery phases

| Phase | Scope | Exit gate |
| --- | --- | --- |
| **0 — Hardware architecture gate** | RN 0.87/TV fork native phone+TV, Media3 `SurfaceView`, codec/HDR/audio/tunneling/offload trials, Windows native D3D11 player composition, Tauri/WebView challenger, device-code/QR, license audit. | **Physical-device** direct play/HDR/subtitles/remote/background music and resource/power benchmarks demonstrate the chosen renderer/engine is viable; publish failures and fallback policy. |
| 1 — Self-hosted foundation | Local bootstrap, server URL settings, QR/manual connection, scoped device pairing, profiles, scanning, PostgreSQL catalog, local/TMDB metadata, shared web player and progress sync. | An unconfigured client pairs securely with an independently hosted server and plays a real library without acquisition services. |
| 2 — Requests and acquisition | Native requester, approval, one indexer path, SABnzbd, quality profiles, import journal, failure recovery, and notifications. | Request-to-available flow survives failure and restart without duplicate acquisition/import. |
| 3 — Native mobile/TV, Windows and music | Tauri Windows GPU player, React Native phone/TV flavors, Media3 native background music/session, remote focus, shared business features and signed APK/installer releases. | Physical-device playback, focus, audio, HDR and power tests pass for declared supported devices; no shared logic forks. |
| 4 — Metadata breadth and protected libraries | TheTVDB, AniDB, MyAnimeList, MusicBrainz, advanced mappings, protected access, PIN/hide behavior, and privacy tests. | Provider terms/contracts verified and protected content absent from all unauthorized surfaces. |
| 5 — Release hardening | Hardware profiles, adaptive delivery, verified cross-platform offline support where feasible, HTTPS/pairing regression suite, backups/restores, signed direct APK/Windows updates, multi-architecture images, and diagnostics. | Required media domains and client paths pass compatibility/privacy tests, with published transcoding/native-plugin limitations. |

“Complete” means the required clients and media domains are implemented and qualified—not that every codec or television has been promised universal support.

### Valuable extensions after the foundation

| Capability | Why add it | Constraint |
| --- | --- | --- |
| Intro/credits markers and chapter previews | Faster navigation and smoother episode viewing. | Prefer local/manual markers first; schedule analysis below playback priority. |
| Watch parties and device handoff | Shared viewing and moving between rooms. | Authorize every participant separately; synchronize playback state, not permissions. |
| Casting and receiver applications | Playback beyond the initial clients. | Implement receiver authentication and source compatibility; protect private libraries. |
| OpenSubsonic and optional scrobbling | Broader music-client interoperability. | Scope credentials, document compatibility, and make external activity sharing opt-in. |
| Subtitle-provider adapters | Better language coverage. | Provider licensing, quotas, file validation, and user-controlled automatic downloads. |
| Migration tools | Adopt existing libraries and watch history without starting over. | Map stable identities, preview changes, preserve originals, and support rollback. |
| Audiobooks and podcasts | Long-form listening, bookmarks, chapters, and feed subscriptions. | Model book/episode progress separately from music tracks; validate feed URLs and retention rules. |
| Live TV and DVR | Tuners, schedules, and recordings in one interface. | Separate milestone for rights, EPG mapping, recording conflicts, and live-stream behavior. |
| Remote/object storage and distributed workers | Larger or geographically separated deployments. | Explicit range/read/rename semantics, authenticated workers, and documented consistency. |

Start with local, explainable recommendations using genre, history, and library availability. Add semantic search or machine-learning recommendations only after ordinary search works well, privacy rules are enforced, and measurements show a useful benefit.

Do not require Kubernetes, Redis, a message broker, Elasticsearch, a public plugin marketplace, or AI services for the initial installation. Add infrastructure in response to a demonstrated bottleneck, not as a prerequisite for watching a film.

## Licensing and research references

### Apache-2.0 project license

**Media Platform's original source code is licensed under the [Apache License, Version 2.0](LICENSE) (`SPDX-License-Identifier: Apache-2.0`).** Include the full root `LICENSE` text in source and release bundles. Preserve required copyright headers, third-party notices, and any `NOTICE` material if contributions or included components call for it. Contributions should be submitted under this licensing arrangement.

The Apache-2.0 declaration covers **the project's authored source**, not all independently licensed dependencies, downloaded media, metadata, fonts, artwork, or proprietary service terms. Apache-2.0 can coexist with separately licensed programs and libraries, but **distributing a composite binary or container still requires license-specific compliance**. Avoid claiming the entire binary is Apache-licensed solely because its own Rust/React code is.

**Distribution choice:** qualify AndroidX Media3/ExoPlayer in the Android/TV APKs and an independently executed, audited **LGPL-compatible FFmpeg build** in server images where possible. **Windows native playback is a release-gated feature:** libmpv may be included only if the actual build, its dependency tree and redistribution obligations are reviewed, or another compliant native backend is chosen. FFmpeg ships under LGPL for eligible configurations, but enabling GPL or nonfree components changes obligations. If Windows libmpv is bundled, qualify its explicitly LGPL-compatible build and every linked dependency first; mpv is GPL by default. GPL components may impose additional reciprocal obligations and cannot automatically be described as Apache-2.0-only distributions.[^mpv-license][^ffmpeg-license]

Keep SPDX/SBOM inventories, binary build flags, reproducible dependency versions, attribution/notice files, and corresponding-source or relinking materials when required. Audit client binaries, server images, subtitle renderers, fonts, and artwork separately. Apache-2.0 does not grant rights to provider data or bundled entertainment content. Review codec patents and distribution obligations for target jurisdictions.

When TMDB integration is enabled, include its required attribution and approved logo in the application's credits, including: “This product uses the TMDB API but is not endorsed or certified by TMDB.” Provider permissions do not confer distribution rights to media itself.[^tmdb]

### Primary-source references

These references support upstream capabilities and constraints, including dated 2026 release evidence and peer-reviewed streaming research. Performance comparisons published by tool authors are not measurements of this repository. Architectural choices and acceptance targets in this README are project recommendations. Mutable documentation must be rechecked when selecting release versions; the two inaccessible anime-provider references are identified separately.

[^rn-087]: [React Native 0.87 release, August 11, 2026](https://reactnative.dev/blog/2026/08/11/react-native-0.87); [official React Native release schedule](https://reactnative.dev/releases/).
[^rn-tvos-releases]: [`react-native-tvos` releases: stable 0.87.1-1, September 18, 2026; 0.88 prerelease](https://github.com/react-native-tvos/react-native-tvos/releases).
[^rn-tvos]: [`react-native-tvos` Android/TV focus, Hermes and Fabric documentation](https://github.com/react-native-tvos/react-native-tvos).
[^media3-battery]: [Android Media3 battery consumption: SurfaceView, TextureView, TV tunneling and offload](https://developer.android.com/media/media3/exoplayer/battery-consumption). Up to 30% is platform guidance **on some devices**, not a Media Platform measurement.
[^media3-surface]: [Android Media3 output surface guidance](https://developer.android.com/media/media3/ui/surface).
[^media3-track]: [Android Media3 track selection, TV tunneling and audio-offload preferences](https://developer.android.com/media/media3/exoplayer/track-selection).
[^media3-111]: [Media3 1.11 release announcement, August 2026](https://android-developers.googleblog.com/2026/08/media3-1-11-whats-new.html).
[^rn-video-v7]: [`react-native-video` v7 Beta and new player API](https://docs.thewidlarzgroup.com/react-native-video/docs/v7/fundamentals/intro/); [upstream TV support status](https://github.com/TheWidlarzGroup/react-native-video).
[^nativewind-v5]: [NativeWind v5 documentation: Tailwind 4 RC, not production-ready](https://www.nativewind.dev/v5).
[^expo-matrix]: [Expo SDK 57 ↔ React Native 0.86 and compatible `react-native-tvos` versions](https://docs.expo.dev/versions/latest/).
[^tauri-native-video]: [Tauri video plugin 0.4 with Media3/GStreamer; upstream proof-of-concept candidate](https://github.com/get-air/tauri-video-plugin). Maintainer claims do not establish independent production benchmarks.
[^flashlist-v2]: [Shopify FlashList v2 vendor benchmark and source](https://shopify.engineering/flashlist-v2). Reported results are not this project's.
[^tamagui-bench]: [Tamagui maintained microbenchmark page](https://tamagui.dev/docs/intro/benchmarks); results depend on a small synthetic test configuration.
[^web-video-quality]: [MDN HTMLVideoElement.getVideoPlaybackQuality](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/getVideoPlaybackQuality).

[^react-193]: [React 19.3 official release, September 9, 2026](https://react.dev/blog/2026/09/09/react-19-3) and [React release versions](https://react.dev/versions).
[^typescript-7]: [TypeScript 7.0 announcement, July 8, 2026](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/). Reported 8–12× improvements are upstream full-build observations, not a media-server benchmark.
[^vite-81]: [Vite 8.1 release announcement, June 23, 2026](https://vite.dev/blog/announcing-vite8-1). Bundled dev mode is experimental.
[^shadcn-v4]: [shadcn/ui: Tailwind v4 and React 19 integration](https://ui.shadcn.com/docs/tailwind-v4).
[^oxlint-type]: [Oxlint/tsgolint type-aware linting stable, July 22, 2026](https://oxc.rs/blog/2026-07-22-type-aware-linting-stable) and [type-aware compatibility guide](https://oxc.rs/docs/guide/usage/linter/type-aware.html).
[^oxfmt-beta]: [Oxfmt beta announcement, February 24, 2026](https://oxc.rs/blog/2026-02-24-oxfmt-beta) and [language support](https://oxc.rs/docs/guide/usage/formatter/language-support).
[^react-compiler]: [React Compiler 1.0 stable, October 2025](https://react.dev/blog/2025/10/07/react-compiler-1).
[^oxc-compiler]: [Oxc's August 2026 experimental React Compiler/Vite integration](https://oxc.rs/blog/2026-08-18-react-compiler-support) and [Oxc compiler maturity note](https://oxc.rs/docs/guide/usage/transformer/react-compiler).
[^utoipa]: [utoipa OpenAPI 3.1 documentation](https://docs.rs/utoipa/latest/utoipa/openapi/).
[^pg-186]: [PostgreSQL 18.6 release, August 13, 2026](https://www.postgresql.org/about/news/postgresql-186-1711-1615-1519-1424-and-19-beta-3-released-3365/).
[^pg-19-plan]: [PostgreSQL 19 beta 4 announcement, September 24, 2026](https://www.postgresql.org/about/news/postgresql-19-beta-4-released-3386/) and [PostgreSQL developers' RC/GA schedule, September 28](https://www.postgresql.org/message-id/915517c4-d0ee-49f9-bbeb-c683ef2b9d3f%40postgresql.org). Release dates are plans, not accomplished releases.
[^ffmpeg-download]: [FFmpeg official download/release page: 9.0.2, September 18, 2026](https://ffmpeg.org/download.html).
[^shaka-releases]: [Shaka Player official 5.2 release log](https://github.com/shaka-project/shaka-player/releases); select a validated maintained 5.2.x patch.
[^bola-paper]: [BOLA: Near-Optimal Bitrate Adaptation for Online Videos (Spiteri et al., 2016)](https://arxiv.org/abs/1601.06748) and [DASH-IF's reference BOLA rule](https://dashif.org/dash.js/pages/usage/abr/bola-rule.html).
[^pensieve-paper]: [Neural Adaptive Video Streaming with Pensieve (Mao et al., ACM SIGCOMM 2017)](https://web.mit.edu/pensieve/). Reported QoE gains concern the authors' experimental comparisons.
[^vmaf-v1]: [Netflix VMAF v1 model documentation, June 2026](https://github.com/Netflix/vmaf/blob/master/resource/doc/models_v1.md), [Netflix VMAF implementation](https://github.com/Netflix/vmaf) and [Netflix technical analysis](https://medium.com/netflix-techblog/vmaf-v1-good-is-not-good-enough-60d7e4244ea8).
[^mse2]: [W3C Media Source Extensions 2 Working Draft, August 7, 2026](https://www.w3.org/TR/media-source-2/).
[^http-range]: [RFC 9110: HTTP Semantics, Range/Content-Range and partial responses](https://www.rfc-editor.org/rfc/rfc9110.html).
[^hls-authoring]: [Apple HLS authoring specification (fMP4, segment/keyframe guidance)](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices/).

[^av2-spec]: [AOMedia AV2 specification v1.0 (final May 28, 2026)](https://av2.aomedia.org/v1.0.0/index.html) and [AOMedia September 2026 early-ecosystem report](https://aomedia.org/press%20releases/AOMedia-Showcase-AV2-Ecosystem-Developments-at-IBC-2026/). Codec specifications and ecosystem readiness are different milestones.
[^av2-icip]: [Lei et al., Video Quality Evaluation Methodology and Result of AV2 Compression Performance (ICIP 2026)](https://arxiv.org/abs/2605.15800). The reported 33.79% VMAF-based BD-rate improvement is a controlled AV2-v13-versus-AV1 research comparison, **not** a deployable platform-wide gain.
[^quic-study]: [Sidhu and Bentaleb, Video Streaming Over QUIC: A Comprehensive Study (2025 preprint)](https://arxiv.org/abs/2505.21769). Trace-driven evidence concerns HTTP adaptive streaming transport/CC, not a production MoQ-for-VOD implementation.

[^rust-stack]: [Axum documentation](https://docs.rs/axum/latest/axum/) and [SQLx repository](https://github.com/transact-rs/sqlx).
[^vite]: [Vite 8 announcement: Rolldown/Oxc integration and React plugin](https://vite.dev/blog/announcing-vite8).
[^android-tv-create]: [Android TV app/manifest and launcher setup](https://developer.android.com/training/tv/get-started/create).
[^tauri-qr]: [Tauri 2 Barcode Scanner plugin](https://v2.tauri.app/plugin/barcode-scanner/).
[^android-nsd]: [Android Network Service Discovery](https://developer.android.com/develop/connectivity/wifi/use-nsd) and [Android NsdManager API](https://developer.android.com/reference/kotlin/android/net/nsd/NsdManager).
[^android-lan-permission]: [Android 17 local-network access changes](https://developer.android.com/about/versions/17/behavior-changes-17).
[^tauri-csp]: [Tauri Content Security Policy](https://v2.tauri.app/security/csp/).
[^pg-queue]: [PostgreSQL SELECT: locking and SKIP LOCKED](https://www.postgresql.org/docs/18/sql-select.html).
[^pg-notify]: [PostgreSQL NOTIFY](https://www.postgresql.org/docs/18/sql-notify.html).
[^jellyfin-codecs]: [Jellyfin codec support and playback paths](https://jellyfin.org/docs/general/clients/codec-support/).
[^media-capabilities]: [W3C Media Capabilities specification](https://www.w3.org/TR/media-capabilities/).
[^mse]: [MDN Media Source Extensions API](https://developer.mozilla.org/en-US/docs/Web/API/Media_Source_Extensions_API).
[^shaka]: [Shaka Player repository and platform support](https://github.com/shaka-project/shaka-player).
[^mpv]: [mpv project overview](https://mpv.io/) and [stable manual](https://mpv.io/manual/stable/).
[^mpv-embedding]: [mpv upstream discussion: gpu-next support in the rendering API](https://github.com/mpv-player/mpv/issues/10810). This is a tracked integration issue, not a guarantee about every embedding path or build.
[^media3]: [Android Media3/ExoPlayer supported formats](https://developer.android.com/media/media3/exoplayer/supported-formats).
[^android-background]: [Android background playback with MediaSessionService](https://developer.android.com/media/media3/session/background-playback).
[^jassub]: [JASSUB documentation and browser/header requirements](https://github.com/ThaUnknown/jassub).
[^ffmpeg-formats]: [FFmpeg format and muxer documentation](https://ffmpeg.org/ffmpeg-formats.html).
[^hardware]: [Jellyfin hardware-acceleration documentation](https://jellyfin.org/docs/general/post-install/transcoding/hardware-acceleration/).
[^android-offline]: [Android Media3 downloading media](https://developer.android.com/media/media3/exoplayer/downloading-media).
[^shaka-offline]: [Shaka offline storage and playback](https://shaka-project.github.io/shaka-player/docs/api/tutorial-offline.html).
[^prowlarr]: [Prowlarr project](https://prowlarr.com/) and [official API entry point](https://prowlarr.com/docs/api/). Detailed endpoint compatibility remains an adapter implementation task.
[^sab]: [SABnzbd API reference](https://sabnzbd.org/wiki/configuration/5.1/api). Negotiate/test the installed server version rather than requiring this documentation version blindly.
[^tmdb]: [TMDB API FAQ: attribution, commercial use, and content restrictions](https://developer.themoviedb.org/docs/faq).
[^tvdb]: [TheTVDB API and data licensing](https://www.thetvdb.com/api-information) and [official API repository](https://github.com/thetvdb/v4-api).
[^musicbrainz]: [MusicBrainz API](https://musicbrainz.org/doc/MusicBrainz_API) and [rate limiting](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting).
[^unverified-anime]: Official reference locations, **not successfully retrieved in this research session**: [AniDB HTTP API](https://wiki.anidb.net/HTTP_API_Definition) and [MyAnimeList API v2](https://myanimelist.net/apiconfig/references/api/v2).
[^opensubsonic]: [OpenSubsonic protocol documentation](https://opensubsonic.netlify.app/).
[^password-storage]: [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
[^authorization]: [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
[^oauth]: [RFC 9700: OAuth 2.0 Security Best Current Practice](https://www.rfc-editor.org/rfc/rfc9700.html) and [RFC 8628: OAuth 2.0 Device Authorization Grant](https://www.rfc-editor.org/rfc/rfc8628.html).
[^pg-search]: [PostgreSQL pg_trgm](https://www.postgresql.org/docs/18/pgtrgm.html).
[^postgres-image]: [PostgreSQL official Docker image: initialization, secrets, and version-specific data layout](https://hub.docker.com/_/postgres).
[^compose-secrets]: [Docker Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/).
[^compose-startup]: [Docker Compose startup and shutdown order](https://docs.docker.com/compose/how-tos/startup-order/).
[^tauri-distribution]: [Tauri Windows installers](https://v2.tauri.app/distribute/windows-installer/) and [Tauri updater](https://v2.tauri.app/plugin/updater/).
[^actions-security]: [GitHub Actions secure use reference](https://docs.github.com/en/actions/reference/security/secure-use).
[^actions-publishing]: [GitHub Actions: publishing Docker images and attestations](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images).
[^mpv-license]: [mpv copyright and build-dependent licensing](https://github.com/mpv-player/mpv/blob/master/Copyright).
[^ffmpeg-license]: [FFmpeg legal and licensing considerations](https://ffmpeg.org/legal.html).

[^rust-199]: [Rust 1.99.0 stable release, October 1, 2026](https://blog.rust-lang.org/2026/10/01/Rust-1.99.0/). Pin the production toolchain in `rust-toolchain.toml`.
[^tauri-212]: [Tauri 2.12.0 release, September 26, 2026](https://v2.tauri.app/release/tauri/v2.12.0/): navigation restrictions, Android Gradle 8.13+, changed app-specific Movies directory, Windows fullscreen improvements and multi-range asset fixes.
[^tauri-211]: [Tauri 2.11.1 security fixes, May 6, 2026](https://v2.tauri.app/release/tauri/v2.11.1/): remote-origin IPC ACL checks and Windows/Android origin spoofing.
[^tauri-http-redirect]: [Tauri HTTP plugin 2.7.0, September 20, 2026](https://v2.tauri.app/release/http/v2.7.0/): opt-in redirect-scope enforcement (`scopeRedirects: true`).
[^av2-container]: [AOMedia AV2-in-ISOBMFF/CMAF, September 15, 2026 Working Group Draft](https://aomediacodec.github.io/av2-isobmff/main/index.html). This draft does not establish a production-compatible HLS AV2 profile.
[^has-review]: [Timmerer et al., “HTTP Adaptive Streaming: A Review on Current Advances and Future Challenges,” ACM TOMM (2025)](https://athena.itec.aau.at/2025/03/acm-tomm-http-adaptive-streaming-a-review-on-current-advances-and-future-challenges/); reviews ABR, QoE and energy-efficiency challenges.
[^gpu-encoder-paper]: [Arunruangsirilert and Katto, “Evaluation of Hardware-based Video Encoders on Modern GPUs for UHD Live-Streaming,” 2025 preprint](https://arxiv.org/abs/2511.18686). Its results depend on selected encoders, GPUs, configurations and live-streaming workloads.
[^anilist-rates]: [AniList GraphQL API rate-limit documentation](https://anilist.gitbook.io/anilist-apiv2-docs/docs/guide/rate-limiting). Limits and temporary degradation may change.
[^docker-attest]: [Docker Buildx GitHub Actions SBOM and provenance](https://docs.docker.com/build/ci/github-actions/attestations/) explains public-source build-argument exposure.
