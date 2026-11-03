# Technical research and technology choices — October 2026

**Project:** Media Platform · **Research cutoff:** 2026-10-11 · **Status:** design investigation, not implementation results.

[Product specification](PRODUCT_SPECIFICATION.md) · [Benchmark protocol](BENCHMARKING.md) · [Architecture decisions](ARCHITECTURE_DECISIONS.md) · [Performance-first client architecture](CLIENT_PERFORMANCE_ARCHITECTURE.md) · [Security model](SECURITY_MODEL.md)

## Executive conclusion

The best **performance-first implementation** is a modular **Rust/Tokio/Axum server, PostgreSQL 18, FFmpeg 9, HLS/fMP4 and HTTP Range**, with **React 19.3 DOM / Vite 8 / Oxc / Shaka** on **web and Windows**, and **React Native 0.87/React Native TV** on **Android and Android TV**, owning a qualified **Kotlin Media3/ExoPlayer `SurfaceView`** playback pipeline. Windows uses the same DOM UI as web through Tauri 2, with a native GPU video renderer candidate to be qualified for D3D11 decode/HDR and licensed distribution.

The original **single React DOM/Tauri Android app** was attractive for UI reuse but is **no longer the selected default**. The tradeoff is explicit: share TypeScript domain features and UI design tokens, while allowing platform UI primitives and native player integration for the highest hardware efficiency and TV/audio correctness. A Tauri 2 native Media3 plugin remains a challenger to benchmark, not an automatically inferior engine or sufficiently proven launch dependency. Google's Media3 documentation reports `TextureView` can raise **whole-device power by up to 30% compared with `SurfaceView` on some devices**; this is external device-dependent guidance, **not a benchmark of React Native over Tauri**.

Optimize **direct-play rate, actual hardware decoder usage, startup, seek, subtitle/HDR/audio fidelity, battery/energy and sustained multi-stream server cost** before new transports or broad AV2 transcode profiles. All clients connect to user-selected self-hosted origins via manual HTTPS, QR, optional untrusted LAN discovery or TV device code. No Google Play or cloud account is required. First-party code is Apache-2.0. Benchmarks and client support remain unverified until hardware tests pass; see [the detailed decision](CLIENT_PERFORMANCE_ARCHITECTURE.md).

## How to interpret the evidence

Evidence types are *not* interchangeable:

| Grade | Evidence | What it can establish | What it cannot establish |
| --- | --- | --- | --- |
| S | Published standards/RFCs | Protocol requirements and interoperable behavior | Every device's implementation and performance |
| R | Peer-reviewed research/papers | Findings under the authors' methods and datasets | Superiority in our unmeasured application |
| U | Upstream product/release documentation | Features, versions, limitations and maturity | Deployment performance in our system |
| B | Vendor/maintainer benchmark | Specific measured comparison on the stated workload | Guaranteed speedup for different hardware/workloads |
| H | Media Platform hypothesis | Sensible implementation choice or target | A completed product, measured result or supported device |

Where a paper and an upstream release disagree, prefer a current product-compatibility test on a real client over generalized claims. We have **not conducted original benchmarks**. Source links are embedded at the relevant claims, with a consolidated index at the end.

## 1. Verified software baseline

| Area | State on 2026-10-11 | Recommended action | Source/evidence |
| --- | --- | --- | --- |
| React | 19.3 stable, released 2026-09-09; View Transitions and Fragment Refs stable | Use 19.3 DOM; make transitions progressive, accessible and reduced-motion-aware | [React release](https://react.dev/blog/2026/09/09/react-19-3) (U) |
| TypeScript | 7.0 stable, released 2026-07-08; compiled in Go; team reports 8–12× full-build speedups | Use TS 7; verify dependencies/project references; no legacy removed flags | [Microsoft release](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/) (U/B) |
| React compiler | React Compiler v1.0 stable; Oxc-native Vite integration **experimental** | Use ordinary Oxc transforms by default; compiler on separate trial branch/flag | [React](https://react.dev/blog/2025/10/07/react-compiler-1), [Oxc August 2026](https://oxc.rs/blog/2026-08-18-react-compiler-support) (U/B) |
| Vite | v8.1, released 2026-06-23; v8 uses Rolldown/Oxc | Stable build baseline; keep bundled-dev-mode experiment off | [Vite 8](https://vite.dev/blog/announcing-vite8), [Vite 8.1](https://vite.dev/blog/announcing-vite8-1) (U/B) |
| React plugin | `@vitejs/plugin-react` 6.1.x offers opt-in experimental Oxc compiler; standard plugin uses Oxc | Pin to compatible 6.1+ patch; no duplicated Babel by default | [Vite plugin changelog](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/CHANGELOG.md) (U) |
| Tailwind/shadcn | Tailwind v4 and React 19 supported by shadcn/ui **on React DOM**, not React Native | Use web/Windows DOM components; share design tokens/headless state; native RN controls and TV focus need platform components | [shadcn documentation](https://ui.shadcn.com/docs/tailwind-v4) (U) |
| Lint | Oxlint stable; `oxlint-tsgolint` type-aware stable since 2026-07-22 (TS7-dependent) | Use Oxlint and stable type-aware rules; retain an independent type-check until equivalent | [Oxlint release](https://oxc.rs/blog/2026-07-22-type-aware-linting-stable) (U/B) |
| Formatting | Oxfmt beta announced 2026-02-24; native TS, Markdown and CSS support | Version-pin and conformance-test; beta must not silently rewrite release docs | [Oxfmt beta](https://oxc.rs/blog/2026-02-24-oxfmt-beta), [language support](https://oxc.rs/docs/guide/usage/formatter/language-support) (U/B) |
| API/database | Rust **1.99.0** (2026-10-01), Axum 0.8.x; SQLx 0.9.x; OpenAPI 3.1 via utoipa | Versioned REST, typed SDK, generated schema, SQLx compile-time checks | [Axum](https://docs.rs/axum/latest/axum/), [SQLx](https://docs.rs/sqlx/latest/sqlx/), [utoipa](https://docs.rs/utoipa/latest/utoipa/openapi/) (U) |
| PostgreSQL | 18.6 supported; PostgreSQL 19 beta 4 as of 2026-09-24 | Production Compose pinned to qualified PostgreSQL 18.x; revisit 19 after GA + recovery testing | [PG 18.6](https://www.postgresql.org/about/news/postgresql-186-1711-1615-1519-1424-and-19-beta-3-released-3365/), [PG19 beta](https://www.postgresql.org/about/news/postgresql-19-beta-4-released-3386/), [schedule](https://www.postgresql.org/message-id/915517c4-d0ee-49f9-bbeb-c683ef2b9d3f%40postgresql.org) (U) |
| Media tools | FFmpeg 9.0.2 released 2026-09-18; latest stable 9.0 branch patch | Use pinned and legally reviewed worker build; capture `-buildconf` and filter/encoder inventory in CI | [FFmpeg downloads](https://ffmpeg.org/download.html), [legal](https://ffmpeg.org/legal.html) (U) |
| Emerging video codec | AOMedia finalized AV2 bitstream spec v1.0 on 2026-05-28, publicly announced in June 2026; first implementations exhibited in September | **Research watchlist**; do not mandate AV2 decoding or a production AV2 transcode/profile yet | [AV2 final specification](https://av2.aomedia.org/v1.0.0/index.html), [AOMedia early implementations, Sept. 2026](https://aomedia.org/press%20releases/AOMedia-Showcase-AV2-Ecosystem-Developments-at-IBC-2026/) (S/U) |
| Player | Shaka 5.2.x maintained stable releases in Sept/Oct 2026 | Adaptive HLS **in browser/Windows WebView only**; Media3 for Android/TV and qualified native Windows alternative; HTML media for browser direct playback | [Shaka releases](https://github.com/shaka-project/shaka-player/releases), [Shaka support](https://github.com/shaka-project/shaka-player) (U) |
| Windows shell | **Tauri 2.12.0**, 2026-09-26 | React DOM desktop shell only by default; app-bound navigation, IPC, D3D11-native video composition/HDR gate. Its Android Movies-dir change concerns an **optional** comparison APK | [Tauri 2.12.0](https://v2.tauri.app/release/tauri/v2.12.0/), [Android TV](https://developer.android.com/training/tv/get-started/create) (U/H) |
| Desktop shell security | Tauri 2.11.1 fixed remote-origin IPC authorization and local-origin confusion. `http@2.7.0` added opt-in `scopeRedirects` | In **Windows Tauri**, prefer ordinary WebView `fetch`; if native HTTP is necessary, enable redirect scope and deny remote IPC capabilities | [Tauri 2.11.1](https://v2.tauri.app/release/tauri/v2.11.1/), [HTTP 2.7.0](https://v2.tauri.app/release/http/v2.7.0/) (U) |
| Mobile/TV renderer | [React Native 0.87.1](https://reactnative.dev/blog/2026/08/11/react-native-0.87) and stable [react-native-tvos 0.87.1-1](https://github.com/react-native-tvos/react-native-tvos/releases), Sept. 2026 | Pin compatible native React/Metro/Hermes/AGP/Kotlin versions; mobile/TV does **not** use Vite bundle or shared DOM components | (U/H) |
| Android playback | [Media3 1.11](https://android-developers.googleblog.com/2026/08/media3-1-11-whats-new.html); [`SurfaceView` recommended](https://developer.android.com/media/media3/ui/surface) | Use hardware `MediaCodec`, direct native surfaces and session services. `TextureView` may use up to 30% more whole-device power **on some** devices; confirm with measurements | [battery guidance](https://developer.android.com/media/media3/exoplayer/battery-consumption) (U) |
| Native video bridges | [react-native-video 7 beta](https://docs.thewidlarzgroup.com/react-native-video/docs/v7/fundamentals/intro/); [Tauri video plugin 0.4](https://github.com/get-air/tauri-video-plugin) | **Evaluate only**, not launch-critical dependency; use direct native module if required capabilities or metrics are missing | (U/H) |
| Emerging packaging | AV2 ISOBMFF/CMAF remained a **Working Group Draft**, 2026-09-15 | Do not expose AV2-only HLS ladders; codec bitstream standardization does not establish interoperable packaged playback | [Working Group Draft](https://aomediacodec.github.io/av2-isobmff/main/index.html) (S/U) |

**Version policy:** These are a point-in-time decision baseline, **not** floating dependency specifications. Use lockfiles, tested patch releases, dependency reviews, weekly security checks and explicit upgrade PRs. The planned PostgreSQL 19 RC on **October 15** and GA on **October 29** were future dates at this cutoff, not evidence of release.

## 2. Playback engine and transport decision matrix

| Candidate | Strengths | Limitations/risk | Decision |
| --- | --- | --- | --- |
| HTML `<video>`/`<audio>` with HTTP Range | Minimal JS/CPU, natural browser hardware-decoder path | Browser codec/audio/subtitle/display differences remain | **Web and compatible Windows fallback** |
| Native Media3/ExoPlayer `SurfaceView` over `MediaCodec` | Low-copy system surfaces, native hardware decode, Android TV/audio session integration, detailed Android telemetry | Device-dependent codecs, HDR, tunneled video, passthrough; RN/native bridge lifecycle | **Android/Android TV default**; test hardware routes |
| Shaka Player 5.2 + HLS/fMP4 | Established browser ABR/managed VOD delivery | Does not itself decode unsupported video; must authorize segments | **Web/Windows browser-managed stream path** |
| hls.js | Mature browser HLS implementation and useful alternative | Maintaining two default players doubles validation unless a concrete defect warrants it | **Fallback experiment**, not production dual stack |
| dash.js | Mature DASH implementation including documented BOLA-based ABR | DASH adds manifest/profile complexity without an initial consumer need | **Defer DASH**, review if a qualified client requires it |
| WebCodecs/WASM HEVC software decode | Possible specialized compatibility paths, frame-level flexibility | CPU, battery, device compatibility and integration cost; can defeat hardware decode | **Do not depend on it** for general video |
| Media Source Extensions 2 (worker/managed source) | Proposed improvements for buffering and performance | W3C Working Draft (2026-08-07), browser behavior varies | **Research only** |
| Media over QUIC / WebTransport | Attractive future live/low-latency transport research | Shaka labels current module experimental and describes live, not VOD, support | **Defer; VOD doesn't need it** |
| AV2 media variants | AOMedia's final 2026 spec and promising controlled rate–distortion research | Early encoder/decoder ecosystem, client and HW decode support not established | **Optional offline lab only**; keep AV1/HEVC/H.264 interoperability baseline |
| GPU-native player in Windows Tauri (libmpv candidate) | Broader native codec/subtitle support and D3D11 accelerated rendering | Embedding/overlay/HDR and GPL-by-default license challenges | **Design/prototype immediately**, ship only after performance and legal gates |
| Media3 inside Tauri 2 Android (`tauri-video-plugin` 0.4 candidate) | Potential DOM reuse *with* native decoder/surfaces | New dependency, no independently verified device matrix, security/overlay risk | **Head-to-head challenger** against RN/Media3; not default |

The relevant standards and specifications are [HTTP range requests, RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html), [Apple HLS authoring](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices/), [CMAF with HLS](https://developer.apple.com/documentation/http-live-streaming/about-the-common-media-application-format-with-http-live-streaming-hls), [MSE 2 Working Draft](https://www.w3.org/TR/media-source-2/), and [Android Media3 formats](https://developer.android.com/media/media3/exoplayer/supported-formats).

### Playback planning inputs

Never use `file extension` or `canPlayType()` alone. Input should include **container, codec/profile/level, bit-depth, transfer characteristics, HDR/Dolby Vision profile, frame rate, peak bit rate, channels/audio codec, subtitle type, display and audio route, decoder availability, network limit and the active client engine version**.

A costed plan ranks: (1) stored compatible version; (2) direct file; (3) remux without encoding; (4) copy video/transcode audio; (5) transcode video/resize/tone map/subtitle burn-in. Persist the selected path and its explanation for the user. Example rejection flags: `CONTAINER_UNSUPPORTED`, `AUDIO_UNSUPPORTED`, `SUBTITLE_BURN_IN_REQUIRED`, `BANDWIDTH_EXCEEDED`, `HDR_CAPABILITY_UNKNOWN`, `DECODER_FAILED`.

### HLS technical defaults

1. Use ordinary **HTTP Range** for a directly compatible full file; implement single-range 206 and 416 correctly, and multi-range if advertised. Preserve `HEAD`, cancellation, proper `Content-Type`, `Content-Range`, `ETag`/conditional requests and streaming back-pressure across proxy/backend.
2. Use **HLS over fMP4** with separate audio/text rendition support when the player/target warrants it. Do not incorrectly label fragmented MP4 as universally CMAF-compliant until conformance tested.
3. Apple's [HLS authoring specification](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices/) recommends nominal **six-second segments**, with suitable keyframe/IDR alignment. Use six seconds as an *experimental baseline*, compare 2/4/8-second variants and tune for JIT seek/startup; this is not a universal mandated segment size for non-Apple devices.
4. Build one on-demand rendition initially. Only advertise multiple adaptive qualities when actually generated and frame-aligned. Stop and clean abandoned transcoders, deduplicate equivalent jobs, bound GPU session count, and protect playback from background metadata scans.
5. Include authorization for `master.m3u8`, child playlists, init segments, media segments, text tracks, fonts and thumbnails. An authorized manifest with a public segment path is an access-control failure.

### Subtitles, HDR and advanced audio

Use standard WebVTT for simple **web** text tracks and evaluate [JASSUB/libass](https://github.com/ThaUnknown/jassub) for high-fidelity ASS/SSA on browsers/WebView2. Media3 native text renderers have a separate compatibility/subtitle corpus. ASS effects, embedded fonts and complex anime styling require a reference-renderer comparison; some need a burn-in fallback. JASSUB/worker features can require cross-origin-isolation headers that must be qualified against the actual authentication and web deployment architecture.

Use real HDR10/HLG/Dolby Vision compatibility samples, end-to-end display checks and carefully reviewed HDR-to-SDR paths. A decoder claiming HEVC is not proof of HDR output. Do not claim Dolby Atmos/DTS passthrough without validating OS/audio route/receiver support. For music, prove **gapless transitions, ReplayGain/R128 volume policy, lossless direct playback and Android background media service behavior**; **native Media3 audio services are required for the selected Android UI**, which remains React Native.

## 3. Research papers and perceptual-quality work

### BOLA (2016, researched buffer-based ABR)

**Paper:** Kevin Spiteri et al., *BOLA: Near-Optimal Bitrate Adaptation for Online Videos* ([arXiv abstract](https://arxiv.org/abs/1601.06748)); also integrated into reference DASH technology ([DASH-IF documentation](https://dashif.org/dash.js/pages/usage/abr/bola-rule.html)). **Type R.**

The paper formulates bitrate selection as a trade-off between high delivered quality and low rebuffering, with buffer occupancy as an essential signal. It includes theoretical analysis and trace-driven experiments. **Implication:** judge an ABR player with buffer and rebuffer metrics under changing networks—not just average bit rate. **Not implied:** a new custom BOLA implementation is necessary when the selected player already has established ABR logic.

### Pensieve (ACM SIGCOMM 2017, trace-driven RL ABR)

**Paper:** Mao, Netravali and Alizadeh, *Neural Adaptive Video Streaming with Pensieve* ([MIT research page](https://web.mit.edu/pensieve/), [ACM SIGCOMM accepted papers](https://conferences2.sigcomm.org/sigcomm/2017/accepted-papers.html)). **Type R.**

The authors report **12%–25% average QoE improvements** against their compared baselines in their network-trace and real-world experiments. **Implication:** choose explicit QoE objectives and reproduce network conditions when comparing players. **Not implied:** ML ABR will provide that benefit in a small self-hosted application; changing the player would add maintenance and evaluation risk.

### Netflix VMAF v1 (June 2026)

**Material:** [upstream model definitions](https://github.com/Netflix/vmaf/blob/master/resource/doc/models_v1.md) and [Netflix engineering discussion](https://medium.com/netflix-techblog/vmaf-v1-good-is-not-good-enough-60d7e4244ea8). **Type U/B (industry research/benchmarks).**

VMAF v1 adds revised models including standard 1080p, phone-oriented and 4K variants, with model-specific viewing conditions and improved treatment of visible artifacts. Netflix reports improved alignment with subjective scores on tested sets. **Implication:** benchmark quality/bitrate Pareto fronts using the *appropriate model* and compare against source-normalized captures. Keep codec settings, upscale/downscale policy, audio, colorspace and model version in every result row. **Limitation:** VMAF is not a certificate that HDR, Dolby Vision, styling, dynamic range or film grain is perceptually correct; conduct human review and other objective checks.

### 2026 AV2 coding-standard paper (ICIP 2026)

**Source:** Zhijun Lei et al., *Video Quality Evaluation Methodology and Result of AV2 Compression Performance*, [ICIP 2026 accepted paper / May 2026 arXiv version](https://arxiv.org/abs/2605.15800) (**R**, author's controlled measurements). AOMedia's separate [AV2 v1.0 specification](https://av2.aomedia.org/v1.0.0/index.html) is **final**, and September 2026 [ecosystem demonstrations](https://aomedia.org/press%20releases/AOMedia-Showcase-AV2-Ecosystem-Developments-at-IBC-2026/) show implementation work (**S/U**).

The research reports **29.81% PSNR-YUV-based and 33.79% VMAF-based BD-rate reduction** for AV2 draft-v13 relative to an AV1 baseline **under the paper's random-access test configuration**. These are not guarantees for all content or a consumer hardware playback test, nor do they establish that Android TV WebViews can decode AV2. The paper used a draft generation before the final v1.0 specification; implementation-level comparisons must use declared encoder/decoder versions and test conditions. **Decision:** track AV2; do not adopt an AV2-only format, AV2 ladder or production on-demand AV2 encoder until broadly qualified device/toolchain support exists. The claimed research gain is not a Media Platform measurement.

### 2025 QUIC transport/QoE study

**Source:** Sidhu and Bentaleb, [*Video Streaming Over QUIC: A Comprehensive Study* (2025 preprint)](https://arxiv.org/abs/2505.21769) (**R/preprint**, trace-driven). The researchers compare congestion-control and implementation behavior for adaptive VOD and low-latency live delivery, finding **implementation differences can materially affect QoE even with nominally identical congestion-control algorithms**. The work concerns video over QUIC/HTTP adaptive-streaming conditions, **not validation of Shaka's experimental MoQ VOD support**. For this product, test HLS via HTTP/1.1, HTTP/2 and HTTP/3 (where deployed) before contemplating an additional media transport. Preserve authenticated byte ranges, manifests and reverse-proxy compatibility.

### 2024 JND-aware live encoder resource research

**Source:** Menon et al., [*Optimal Quality and Efficiency in Adaptive Live Streaming with JND-Aware Low latency Encoding* (2024)](https://arxiv.org/abs/2401.15343) (**R/preprint**). The authors study encoder presets, thread allocation, coding complexity and bitrate ladders against real-time encode constraints and perceptual-quality thresholds; claimed gains concern the tested live HEVC setup. **Transferable idea:** benchmark constrained encoding throughput, quality and energy together, and choose hardware/preset defaults by the actual server profile. **Not transferred:** the reported result or exact ladder to self-hosted video-on-demand transcoding.

### Codec and encoder selection

We found no independent cross-device result establishing that **AV1 is the fastest viable real-time output on all home server CPUs/GPUs**. Compression ratio, decode availability, encoding real-time factor and hardware encoder count differ materially. Test H.264 fallback, HEVC and AV1 *per source and target machine*; use AV1 for offline derived versions or on-demand only if the measured codec/decoder/latency results justify it. Do not recommend a blanket codec re-encode policy from benchmark headlines.

The choice to avoid ubiquitous pre-encoding is a project engineering hypothesis, not a claim derived from a single paper. It minimizes storage amplification and upfront CPU work while preserving source quality.

## 4. Build and development benchmarks (third-party claims only)

| Source/benchmark | Published upstream result | Method/limitation | Engineering decision |
| --- | --- | --- | --- |
| [Vite 8 launch](https://vite.dev/blog/announcing-vite8) | Linear production build **46s → 6s**; other reported reductions in separate companies | Real deployments reported by maintainers, not a controlled Media Platform run | Use Vite 8; measure cold and warm local builds |
| [Vite 8.1 launch](https://vite.dev/blog/announcing-vite8-1) | Bundled dev mode **~15×** startup in an initial synthetic 10k-React-components case | Explicitly **experimental** and benchmark-specific | Keep off by default; evaluate only if dev startup becomes slow |
| [TypeScript 7 stable announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/) | Roughly **8–12×** improvements on native port full builds | Tool-author cross-project comparison, not playback workload | Use TS7 in shared monorepo; benchmark types separately |
| [Oxlint type-aware stable release](https://oxc.rs/blog/2026-07-22-type-aware-linting-stable) | **12–18×** faster than ESLint + typescript-eslint on four named repositories | Apple M4 Pro, matching TypeScript 7 project configs | Use stable `tsgolint`; record lint correctness as well as time |
| [Oxc React Compiler support](https://oxc.rs/blog/2026-08-18-react-compiler-support) | More than **10×** faster React Compiler transform than Babel in preliminary comparison | Experimental compiler integration; not proof of total application speed | Run compiler equivalence, behavior and total bundle benchmarks before adoption |
| [Oxfmt beta](https://oxc.rs/blog/2026-02-24-oxfmt-beta) | More than **30×** faster than Prettier on publisher's initial-run comparison | Beta, tool-specific | Pin, test formatting compatibility, avoid surprise diffs |

Build-tool time savings and media-streaming throughput are independent axes. A fast frontend compiler cannot improve transcoding speed, and a faster Rust HTTP router cannot make a device decode an unsupported HEVC profile.

## 5. Architecture and operational considerations

**Server and jobs.** A Rust/Tokio/Axum modular monolith with SQLx/PostgreSQL is a pragmatic first deployment. Scanning, downloads, import and FFmpeg work run in bounded workers. Durable work uses PostgreSQL `SKIP LOCKED`, leases and an outbox; execution remains *at least once* and idempotent. Keep high-priority playback sessions separate from background scans. [PostgreSQL reference](https://www.postgresql.org/docs/18/sql-select.html) (S/U).

**Search and metadata.** Start with PostgreSQL full text + `pg_trgm`, aliases and provider-specific identity, not Elasticsearch or vector infrastructure. Use extensible adapter manifests, provenance and reversible match decisions. TMDB, TheTVDB, AniDB, MyAnimeList and MusicBrainz have distinct terms and quota models; don't treat all provider content as freely redistributable. [TMDB terms/FAQ](https://developer.themoviedb.org/docs/faq), [TVDB API](https://www.thetvdb.com/api-information), [MusicBrainz rate limits](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting) (U).

**Acquisition.** Native requester + optional Newznab/Prowlarr adapter + SABnzbd API. Treat submission acknowledgments, job reconciliation and imports as separate durable stages. Support user-owned lawful media; no credentials/indexers/content are bundled. [SABnzbd API](https://sabnzbd.org/wiki/configuration/5.1/api) (U).

**Self-hosted pairing.** Web app and API should share the same origin behind a reverse proxy. Packaged **Windows Tauri** assets are a different origin and need explicit CSP, CORS, secure credentials and authenticated playback URL handling. React Native clients also require scoped HTTPS and authenticated playback handling; their network/native bridge is not a WebView and must guard redirects/deep links and native credentials. Pairing via QR is **account-scoped, short-lived and single-use**; TV uses an RFC 8628-inspired user/device-code confirmation flow. Discovery via mDNS/DNS-SD is a hint, not an authentication mechanism, and may not cross Docker bridges or VLANs. [OAuth device flow RFC 8628](https://www.rfc-editor.org/rfc/rfc8628.html), [Tauri CSP](https://v2.tauri.app/security/csp/), [Android NSD](https://developer.android.com/develop/connectivity/wifi/use-nsd) (S/U).

**Protected libraries.** Treat PIN unlock and 'hide' as separate defense layers: access controls on metadata, search, media, artwork, playlists, thumbnails, notifications, device now-playing, proxy caches and offline packages. Default no exporting, casting, DLNA or provider sharing. TMDB's content restrictions require a separate adult-library provider policy. Apache-2.0 covers authored project code, not FFmpeg/other binaries or codec patents. [TMDB](https://developer.themoviedb.org/docs/faq), [FFmpeg license guidance](https://ffmpeg.org/legal.html), [mpv license/builds](https://github.com/mpv-player/mpv/blob/master/Copyright) (U).

## 6. Platform acceptance gates

| Gate | What to prove on real hardware | Consequence of failure |
| --- | --- | --- |
| React Native Android TV/Media3 | Launcher and focus, remote D-pad/Back, keyboardless pairing, MediaCodec **hardware** decoder proof, `SurfaceView`, 4K HDR output, audio passthrough, ASS/PGS cases, native streams, resume after lifecycle | Fix native media/TV integrations; benchmark alternate engine only with equal codec/energy/security tests |
| Windows Tauri with GPU-native player | D3D11VA or other qualified HW decoder, GPU render/composition, HDR output/SDR fallback, subtitles, overlay/fullscreen, memory and audio route; verify codec binary license | Fall back to HTML/Shaka and server remux where compatible; choose another native Windows player or revised compositor |
| React Native Android phone | Media3 SurfaceView, rotation/PiP, seek/battery/thermal, Bluetooth controls, Keystore, offline downloads and `MediaSessionService` for screen-off music | Fix RN native module/service and fallback only for unsupported formats |
| Tauri Android + Media3 challenger | Same device/media power, HDR, remote, subtitles and security vs RN baseline; independent packaging and plugin audit | Remains optional proof of concept; no unified engine claim |
| Browser/PWA | Chrome/Firefox/Safari-capable relevant codec paths, Shaka/Range, accessibility, subtitle fallbacks and quality counters | Clear unsupported-format messages, secure server fallback and browser compatibility matrix |
| Windows/Linux server | ffprobe/FFmpeg GPU profiles, container GPU access, session quotas, P-08 multi-stream pressure and interrupted cleanup | Fall back to bounded CPU encode or change documented minimum hardware |
| Home networking | LAN HTTPS, manual URL, QR and TV code, offline settings, mDNS optional, VPN/remote, cert rotation | Keep manual URL and scoped HTTPS pairing functional before release |

## 7. Revisit conditions and experiments

1. **Native video integration:** Media3/Kotlin is the **Android baseline**, not a fallback. Prototype Windows GPU-native player early and benchmark a Tauri Media3 challenger; reconsider renderer unification only after all real-device gates and measured efficiency hold.
2. **DASH:** add only if a real, tested target cannot be served well by the HLS/direct paths.
3. **WebCodecs/MSE2/MoQ:** revisit when browsers stabilize the API and a reproducible on-demand workload shows an advantage, not because a draft exists.
4. **React Compiler native Oxc:** enable after React Compiler lint checks, visual regression, TV focus, hook behavior, bundling and performance parity; otherwise keep proven Oxc transform baseline.
5. **PostgreSQL 19:** evaluate after production GA, security patching, image publication, SQLx compatibility, migrations, backup/restore, and regression testing. A beta feature list isn't a deployment case.
6. **Pre-generated AV1:** evaluate when storage/bandwidth usage justifies extra copies and a benchmarked offline encoding plan can preserve quality while respecting storage limits.
7. **Redis or microservices:** introduce only if PostgreSQL queues or single-process isolation become an observed limitation on supported home-server hardware.

## 8. Additional peer-reviewed and recent primary-source findings (October 11 update)

### HTTP adaptive streaming: quality **and** energy

Timmerer et al.'s [*HTTP Adaptive Streaming: A Review on Current Advances and Future Challenges*](https://athena.itec.aau.at/2025/03/acm-tomm-http-adaptive-streaming-a-review-on-current-advances-and-future-challenges/) in **ACM Transactions on Multimedia Computing, Communications, and Applications (2025)** surveys ABR algorithms, quality of experience and energy efficiency. It does **not** provide a validated answer for our React DOM/Shaka, React Native/Media3 and Tauri Windows player combination. The project decision is to establish a baseline with Shaka's existing ABR; measure startup-to-first-frame, stall ratio, switch count, wasted downloaded bytes, device energy/thermal behavior and server power before attempting a custom ABR controller. A server-based NAS/mini-PC workload is not necessarily equivalent to mobile streaming energy studies.

**Transferability rating:** R (peer-reviewed), **decision impact:** meaningful; **performance claim:** none. See [P-01/P-02 and proposed P-06](BENCHMARKING.md).

### Hardware encoders: test actual GPUs, not marketing codecs

Arunruangsirilert and Katto's [*Evaluation of Hardware-based Video Encoders on Modern GPUs for UHD Live-Streaming*](https://arxiv.org/abs/2511.18686) (November 2025 preprint) compares rate–distortion, encoding throughput and power across selected NVIDIA/Intel and Qualcomm hardware, with perceptual measurements including VMAF. It finds important efficiency/speed tradeoffs; it does **not** establish that one codec/GPU/FFmpeg preset wins for every home server, does not measure this project's HLS pipeline and studies a live-UHD workload rather than local on-demand mixed-source libraries. The public scholarly record also describes an earlier 2024 conference version; do not double-count these as independent replications.

**Decision:** Benchmark software libx264, hardware H.264, hardware HEVC and hardware AV1 where supported, recording exact generation, driver, PCI/device ID, preset, decoded/encoded surfaces, CPU/GPU usage, whole-system watts, startup delay, 1× real-time factor, and offline perceptual-quality scores. Include *transcode-plus-tone-map-plus-audio-plus-subtitle* pipeline cost, not encoder fps alone. Never extrapolate single-stream FPS into sustainable simultaneous streams without load and thermal tests.

### Better packaging is more important than adopting AV2 immediately

AOMedia's final [AV2 bitstream v1.0](https://av2.aomedia.org/v1.0.0/index.html) and the [2026 ICIP experimental evaluation](https://arxiv.org/abs/2605.15800) are relevant research, but the [AV2 storage binding for ISOBMFF/CMAF](https://aomediacodec.github.io/av2-isobmff/main/index.html) was still explicitly a **Working Group Draft on September 15, 2026**. Hardware decode, Android native Media3/TV codec support, browser Shaka demuxing and practical FFmpeg HLS compatibility cannot be inferred from standard status. Retain H.264/AAC as universal compatibility fallback, capability-gated HEVC/AV1 and optional **offline-only AV2 experiments**.

For production HLS, use [Apple HLS authoring](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices/) and [FFmpeg HLS muxer](https://ffmpeg.org/ffmpeg-formats.html) guidance. Verify IDR-aligned boundaries, matching rendition timestamps, valid init fragments and truthful `EXT-X-INDEPENDENT-SEGMENTS` signaling. Test 2/4/6/8-second segments on the same source and network traces. A nominal six-second target is a *first experiment*, not a claim of optimality across low-powered TVs and seeking-heavy scenarios.

### Tauri September 2026 changes affect **Windows** security and optional challenger packaging

The [Tauri 2.12.0 release](https://v2.tauri.app/release/tauri/v2.12.0/) includes `limitNavigationsToAppBoundDomains`, Android Gradle **8.13** minimum, a new app-specific Movies directory for `$VIDEO`/`video_dir()` on **optional Tauri Android**, and changes to Windows fullscreen/media/asset behavior. For selected Windows and optional Tauri challenger builds these are **migration and acceptance-test requirements**, not proof that 4K HDR on Windows or TV now works. The Windows Tauri installation also needs [Tauri 2.11.1](https://v2.tauri.app/release/tauri/v2.11.1/) remote-origin protections, and any native HTTP use needs [`http@2.7.0`](https://v2.tauri.app/release/http/v2.7.0/) with opt-in `plugins.http.scopeRedirects: true`. A user's selected media origin may exchange data, but should never be allowed to invoke Tauri's privileged app commands. See the [threat model](SECURITY_MODEL.md).

### Provider integration and release reproducibility

TheTVDB's [current licensing page](https://thetvdb.com/api-information) explicitly prohibits using its data/images in connection with pornographic content; TMDB has separate restrictions. The protected adult pipeline must therefore default to local metadata and review individual permitted providers, not merely add a PIN to a TMDB/TheTVDB catalog. SABnzbd's [API](https://sabnzbd.org/wiki/configuration/5.1/api) distinguishes a full key from an NZB-only submission key; its examples put the API key in the URL, making server-side-only calls and query redaction necessary. AniList's [GraphQL rate-limiting guide](https://anilist.gitbook.io/anilist-apiv2-docs/docs/guide/rate-limiting) includes reduced service-limit states, requiring adaptive throttling rather than hard-coded success assumptions.

For OCI releases, [Docker Buildx's provenance documentation](https://docs.docker.com/build/ci/github-actions/attestations/) cautions that ordinary build arguments may be visible in publicly attested metadata. Never pass keys as Docker build args; use BuildKit secrets and inspect generated provenance/SBOM before publication. Release provenance documents must be **generated from actual artifacts**, not templated into existence in the design phase.

### Research verdict

**Adopt as planned baseline:** Rust 1.99 pinned, Tauri 2.12 patched on **Windows**, React DOM 19.3 + Vite 8.1/Oxc on **web/Windows**, React Native 0.87.1 / React Native TV 0.87.1-1 with **Media3 1.11 native SurfaceView on Android/TV**, TypeScript shared packages, FFmpeg 9.0.2, Shaka 5.2 **web**, PostgreSQL 18.x, tested HLS/Range and secure client pairing. **Prototype and qualify:** Windows native GPU player/HDR, Tauri Media3 native-video challenger, TV tunneling/audio passthrough, Oxc React Compiler, HLS ladder optimization, source-derived hardware AV1 transcode. **Track only:** AV2 production ladders, native MoQ, MSE2 features, fully custom ML ABR and PostgreSQL 19 prerelease deployments. No first-party throughput or compatibility benchmark exists yet.

## Primary source index

**Standards:** [RFC 9110 ranges](https://www.rfc-editor.org/rfc/rfc9110.html); [RFC 8216 HLS](https://www.rfc-editor.org/rfc/rfc8216); [Apple HLS authoring](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices/); [W3C Media Capabilities](https://www.w3.org/TR/media-capabilities/); [W3C MSE 2 (Working Draft)](https://www.w3.org/TR/media-source-2/); [RFC 8628 device authorization](https://www.rfc-editor.org/rfc/rfc8628.html); [OAuth security BCP RFC 9700](https://www.rfc-editor.org/rfc/rfc9700.html).

**Papers and industry research:** [ICIP 2026 AV2 comparison](https://arxiv.org/abs/2605.15800), [2025 QUIC transport study](https://arxiv.org/abs/2505.21769), [2024 JND-aware encoder allocation](https://arxiv.org/abs/2401.15343), [AV2 specification](https://av2.aomedia.org/v1.0.0/index.html), [BOLA](https://arxiv.org/abs/1601.06748), [Pensieve (MIT)](https://web.mit.edu/pensieve/), [VMAF v1 models](https://github.com/Netflix/vmaf/blob/master/resource/doc/models_v1.md), [VMAF v1 tech article](https://medium.com/netflix-techblog/vmaf-v1-good-is-not-good-enough-60d7e4244ea8).

**Mobile/video platforms:** [React Native 0.87](https://reactnative.dev/blog/2026/08/11/react-native-0.87), [RN TV fork](https://github.com/react-native-tvos/react-native-tvos/releases), [Android Media3 power](https://developer.android.com/media/media3/exoplayer/battery-consumption), [Media3 surface](https://developer.android.com/media/media3/ui/surface), [Media3 formats](https://developer.android.com/media/media3/exoplayer/supported-formats), [Tauri native-video candidate](https://github.com/get-air/tauri-video-plugin).

**Versions and engineering:** [React](https://react.dev/versions), [TypeScript](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/), [Vite](https://vite.dev/blog/announcing-vite8-1), [Oxc React compiler](https://oxc.rs/blog/2026-08-18-react-compiler-support), [Oxlint TS7](https://oxc.rs/blog/2026-07-22-type-aware-linting-stable), [FFmpeg](https://ffmpeg.org/download.html), [Shaka](https://github.com/shaka-project/shaka-player/releases), [PostgreSQL](https://www.postgresql.org/about/news/), [Tauri](https://v2.tauri.app/start/), [Media3](https://developer.android.com/media/media3/exoplayer/supported-formats).

**Caveat:** References with rolling release lists may change after this dated review; use their release histories to establish which version existed at the cutoff.
