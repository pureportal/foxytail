# Benchmarking and device qualification protocol

**Project:** Media Platform · **Baseline:** October 11, 2026 · **Status:** reproducible benchmark plan. **No project performance claims are established.** Functional qualification is tracked in [implementation status](IMPLEMENTATION_STATUS.md).

[Product specification](PRODUCT_SPECIFICATION.md) · [Research dossier](TECHNICAL_RESEARCH_2026.md) · [Architecture decisions](ARCHITECTURE_DECISIONS.md) · [Native client decision](CLIENT_PERFORMANCE_ARCHITECTURE.md)

## Goals and non-goals

The October 17 [physical AMF sample](verification/host-amf-20261017.json) and [API streaming check](verification/amf-api-streaming-20261017.json) verify bounded SDR functionality on one Radeon RX 9070/driver combination. Their elapsed times were collected during development activity and are not reference benchmark, QoE, energy, HDR or physical-client results. The benchmark protocol below remains required.

The goal is to learn whether users can **discover and connect a self-hosted server, browse and request media, start playback quickly, seek correctly, and continue watching/listening** on each declared client. Tests must expose resource bottlenecks and quality regressions. Optimizing an isolated Rust handler from 0.2 ms to 0.1 ms does not matter if client playback stalls for 10 seconds because the media path is wrong.

Test claims must report *hardware, inputs, sample sizes, percentiles, failures, software versions and confidence limits*; compare like with like. Include unfavorable cases. Do not use marketing or upstream framework benchmark numbers as project results.

## 1. Required benchmark artifacts

Each published run contains:

- `manifest.json`: Git commit/tag, date/time (UTC), benchmark harness version, server/client versions, feature flags, dependencies and encoder versions (`ffmpeg -version` and `-buildconf`), Postgres version, test corpus hash, network profile and test pass/fail policy.
- `host.json`: CPU/cores, RAM, GPU/driver/encoder-capability inventory, operating system/kernel, filesystem, disk/NAS, containers/quotas, power mode and server connection type. Avoid public serial numbers and private hostnames.
- `client.json`: device class, OS/API version, browser/WebView2 or React Native/React Native TV/Media3 version, selected decoder **name and hardware/software type**, SurfaceView/TextureView, TV model class, network, HDR/audio route, display capabilities, native bridge status and test permissions.
- `traces/`: per-playback/session events and monotonic client time deltas; exclude media titles and all secrets. Use synthetic IDs and redact IPs/paths/tickets.
- `metrics.csv` or structured `results.json`: every individual trial, failures, output artifacts, and aggregate statistics; record both cold and warm runs.
- `report.md`: methodology, deviations, unexpected behavior, comparative plots, confidence intervals when estimable, and linked reproduction steps.

The official JSON schema should be versioned once implemented; a result without hardware, source hash and sample size **must not be called comparable**.

### Example result envelope — not a measured result

```json
{
  "schema_version": "proposed-v1",
  "project_commit": "UNSET",
  "date_utc": null,
  "environment_id": "linux-mini-pc-placeholder",
  "client_id": "android-tv-media3-surfaceview-placeholder",
  "scenario": "h264-direct-lan",
  "source_sha256": "UNSET",
  "runs": 0,
  "measurements": {
    "startup_to_first_frame_ms_p50": null,
    "startup_to_first_frame_ms_p95": null,
    "rebuffer_ratio": null,
    "dropped_frame_ratio": null,
    "seek_to_frame_ms_p95": null
  },
  "status": "not_measured"
}
```

Never include credentials, pairing codes, library titles, metadata-provider responses, original user media filenames or adult-library names in benchmark logs.

## 2. Reference hardware and network matrix

Use *actual, recorded specifications*, not a misleading generic claim such as “works on all 4K TVs.” The named classes below are illustrative fixtures, **not prerequisites for using the software**.

| Profile | Suggested hardware class | Purpose |
| --- | --- | --- |
| Server S0 | x86_64 4-core CPU, 8–16 GB RAM, SSD, **no dedicated encoder** | CPU-only deployment, scan and 1080p fallback behavior |
| Server S1 | Intel iGPU mini PC supporting the selected QSV/VA-API profile | Realistic low-power home host and hardware transcode |
| Server S2 | AMD or NVIDIA GPU host with driver/container encoder access | HW encode concurrency, tone mapping, device pass-through |
| Server S3 | NAS/small server with large library on HDD or network mount and separate DB/cache SSD | Spinning disk, SMB/NFS interruption, cache pressure and unmounted volume safety |
| C1 browser | Windows or Linux Chromium plus Firefox; optionally Safari where available | Direct/Range, HLS/MSE/native HLS, software-vs-hardware support |
| C2 Windows app | Tauri/React DOM Windows with native D3D11-assisted player and browser fallback, SDR and HDR monitors | Native decoder/renderer, overlays/compositor, GPU/VRAM, fullscreen, HDMI audio and browser comparison |
| C3 Android phone | React Native 0.87/Media3 on low/mid/high hardware; native `SurfaceView` output | Hardware codec path, battery/thermal, rotate/PiP, offline, notifications, screen-off music/audio offload |
| C4 Android TV | React Native TV 0.87.1-1/Media3 on at least two **physical** TV/Google TV devices (budget and HDR model) | D-pad/Back/focus, HDR, passthrough, tunneling, subtitle fidelity, 4K frame timing, HLS |

Record all actual hardware and version details for every published result. Explicitly indicate tests **not run**, especially television HDR/audio passthrough, Android background service and native plugin pathways.

| Network profile | Example fixture | Questions |
| --- | --- | --- |
| Local wired baseline | Measured 1 Gbit/s link, low jitter, server-local SSD | Best-case startup/seek/catalog latency; no WAN effects |
| Real home Wi-Fi | Recorded 2.4/5/6 GHz, signal/throughput, roam events | Variation, battery, Wi-Fi dropouts |
| Limited remote | 6, 12 and 20 Mbit/s constrained links | Quality ladders, buffer recovery, audio conversion |
| Latency/loss | 40–120 ms RTT and separately 0.1%, 1% loss | Time to first frame, ABR, reconnect, HTTP retry correctness |
| Short outage | 5 s and 30 s disconnect during streaming and acquisition reconciliation | Recoverability and idempotent resumption |
| VPN/reverse proxy | LAN and tunneled HTTPS over same content/client | Origin/certificate switching, token scopes, header and range handling |

For impairment use a reproducible, **test-only** network emulator (`tc netem`, a disposable proxy or equivalent) and document its placement. Never impair the user's live network or production containers during development tests.

## 3. Legal and deterministic media test corpus

Sources must be legally distributable or synthetic, with stable checksums, documented generators and decoder/reference expectations. Test public-domain/open-license content only when its actual redistribution terms allow it. Keep a private unshipped stress corpus for formats that cannot be redistributed.

| Family | Required cases | Why |
| --- | --- | --- |
| Video codecs | H.264 8-bit, HEVC Main/Main10, AV1 8/10-bit, optional legacy codec | Detect direct-play capability and conversion decisions |
| Containers | MP4, Matroska, WebM; fragmented MP4/HLS | Verify container vs codec decisions and remux correctness |
| Resolutions | 480p, 720p, 1080p, 4K; 24/30/60 fps; variable frame rate | Decoder, buffer, bitrate limits and performance |
| HDR | SDR, HDR10 PQ, HLG; licensed Dolby Vision test assets where permitted | Display path versus SDR tone mapping; avoid generic HDR claims |
| Audio | AAC, Opus, MP3, FLAC, AC-3, E-AC-3 and unsupported multi-channel cases | Audio copy/transcode, downmix quality, passthrough claims |
| Text subtitles | SRT, WebVTT, SSA/ASS with fonts, positioning, animated signs and karaoke | Fidelity vs burn-in fallback |
| Bitmap subtitles | PGS or VobSub where test assets permit | Subtitle renderer capability and forced-video-transcode decisions |
| Edge cases | Bad timestamps, truncated MP4, unusual aspect ratio, high peak bitrate, corrupt tags | Crash safety and bounded fallback loops |
| Music | Gapless album, ReplayGain/R128 tags, FLAC/lossless, huge compilation | Music performance/continuity and metadata handling |
| Catalog | 1k/10k/100k video items and >100k music tracks with aliases | Search, browsing, scanner and incremental indexing |
| Access | Synthetic protected items/anonymous accounts/locked profiles | Privacy/leak tests without explicit personal or sexual imagery |

Media tests must capture both **on-disk source characteristics** and **the actual stream received by the client**. A selected H.264/AAC output does not prove proper frame order, drift-free audio, correct colors or subtitle fidelity.

## 4. Playback QoE metrics and measurement

| Metric | Exact definition | Important qualifiers |
| --- | --- | --- |
| Start-to-first-frame | Client monotonic timestamp from accepted Play action to first presented decoded video frame; use `requestVideoFrameCallback` in browsers; Media3 `AnalyticsListener`/surface first-frame callbacks on Android, native player events on Windows; verified fallback otherwise | Record server warm/cold, file type, auto-play restrictions, client GPU path |
| Seek latency | From user seek action to first presented frame at/after intended seek position with stable playback | Test forward/backward and ungenerated transcode ranges; compare actual position/tolerance |
| Rebuffer ratio | Sum of unintended buffering time after initial start / active playing time | Exclude user pause and explicit seek; report stall count and distribution as well |
| Dropped frames | Frames dropped / presented plus dropped frames, where observable and meaningful | Some browsers/players lack counters; use `AnalyticsListener`/decoder counters natively, mark unavailable, never fake 0% |
| Startup failures | Failed attempts / initiated attempts, with fallback reasons | Report timeout, decode error, inaccessible file, auth expiry separately |
| Direct-play ratio | Completed sessions on unchanged original bytes / compatible initiated sessions | Also report remux, audio-only and video-transcode shares; no optimistic double counting |
| Transcode real-time factor | Encoded media seconds / elapsed encoding seconds on warm worker | `>=1` sustained is the minimum for one real-time stream; multiple sessions need measured headroom |
| GPU/CPU pressure | Encoder utilization, shared memory, CPU, RSS, storage I/O and thermal flags during playback | GPU busy/thermal throttling are compatibility constraints, not just stats |
| Native decode classification | Actual Android `MediaCodec`/Media3 decoder name and acceleration flag; Windows selected decoder/adapter and copyback usage | **Never** infer hardware acceleration solely from configuration or process GPU busy percentage |
| Frame rendering and UI latency | Android `SurfaceView`/`TextureView`, rendered vs dropped frames and RN D-pad/touch input-to-frame; Windows compositor/overlay frame pacing | Separate native video cadence from React JS thread and layout performance |
| Energy | Phone/TV whole-device playback watts (or standardized battery discharge proxy) and server idle-adjusted watt-hours/stream | Report measured method, confidence, thermal state and charger/display/network; do not copy Google's up-to-30% cross-device warning as our result |
| Audio gap | Audible silence/overlap at gapless album track boundary, measured from output when possible | Browser audio events alone may not reveal actual clicks/gaps |
| Memory & cache | Client process peak memory and server cache/worker RSS over long playlist sessions | Report leak slope and policy-driven cache eviction |

Do not infer first decoded frame from the `loadedmetadata` or `canplay` event alone. Use time from real user interaction to visible frame; for TV devices without fine timing APIs, augment with hardware or instrumentation and mark precision.

### Test repetitions and statistical rules

For lightweight trials, collect at least **30 independent playback trials per scenario** where feasible. Report p50, p95, max, failure count, warm/cold split and a confidence interval or limitations. Test long-running sessions separately (e.g., 60+ minutes). Do not average away missing/failed runs; include them and categorize timeout failures.

Only compare variants on the **same server, client, source, negotiated output, power profile, and network impairment** unless the variable under study is one of those. Randomize trial order for competing encoder/player configurations to reduce warm-cache and thermal bias. Check both GPU decoder and encoder paths on real hardware rather than inferring acceleration from settings.

### Proposed acceptance targets (unverified)

| Measurement | Initial target | Qualification |
| --- | --- | --- |
| Search API warmed p95 | Under 200 ms | 100,000 media items, declared S0 hardware and representative mixed query set |
| Compatible LAN direct-play startup p95 | Under 2.0 s | Warm SSD + wired baseline + known supported H.264/AAC fixture |
| LAN seek p95 | Under 1.0 s | Compatible directly served file with appropriate keyframe placement |
| 1080p hardware-transcode startup p95 | Under 8.0 s | Hardware fixture named in published result; no 4K extrapolation |
| Rebuffering | Under 0.5% baseline active play time | Stable wired fixture, excluding pause/seek; separate impaired network targets |
| Audio gaplessness | No audible discontinuity in qualified gapless fixture | Compare captured output against expected reference; mark unsupported clients |
| Privacy | **Zero** unauthorized metadata/asset/media leaks in regression matrix | Deny by default, locked state and after revocation, including proxy/CDN/service worker |
| Crash recovery | **Zero** data loss/duplicated final imports during fault injection | Durable transitions and filesystem/database reconciliation |
| Device pairing | **Zero** replay/expired/cross-server token successes | Verified TLS and server-bound approval on all tested clients |

These are **project success criteria, not results**. The reference hardware/software definitions must be fixed before turning targets into release gates.

## 5. Benchmark experiments by decision

### P-01: Direct play vs remux vs transcode

For each video/audio/subtitle fixture, compute the planner's chosen path. Verify that the original stream is not decoded/re-encoded for direct/remux cases; record all transformation metadata, startup, CPU/GPU/RSS and network bytes. Test a deliberate incompatible audio track that should trigger *audio-only conversion* while preserving video.

Failures to watch: unnecessary conversion, incorrect seeks after remux, transcoding loop, permissions crossing session boundaries, audio/subtitle track drift and leaking stale HLS segments after unlock revocation.

### P-02: HLS segment duration and ladder

Compare **2, 4, 6, 8 seconds** target durations on the same encoder and source. Measure startup, seek-to-frame, rebuffering, bytes/request, manifest overhead, startup when no first segment exists, and behavior when an encoded rendition is not yet complete. Use Apple's HLS authoring guidance as a starting point—not as proof that 6 seconds wins on a native Android TV Media3 player.

Compare no adaptive ladder (one on-demand rendition) with small ladders only if the server can generate the proposed renditions without stalling, and only if aligned keyframes permit switching. Test Shaka's ABR quality with controlled bandwidth drops; collect quality choices, buffer levels and stalls, not just highest selected resolution. Papers informing this approach: [BOLA](https://arxiv.org/abs/1601.06748) and [Pensieve](https://web.mit.edu/pensieve/).

### P-03: Encoder throughput, energy and perceived quality

For each hardware fixture, record **codec, encoder library/device, bit depth, build flags, resolution, frame rate, target bitrate/quality factor, tone mapping, input/output colorspaces, CPU/GPU load, power estimate, output size, elapsed time and actual decoding performance**.

Candidate paths: hardware H.264 via available QSV/VA-API/NVENC; device-supported HEVC/AV1; and an approved, independently licensed CPU encoder for offline tests. **AV2 may be included only in a separately labeled, offline research matrix** using named reference encoder/decoder versions and the [AV2 v1.0 standard](https://av2.aomedia.org/v1.0.0/index.html); the [ICIP 2026 reported BD-rate gains](https://arxiv.org/abs/2605.15800) must not be applied to consumer client playback or claimed as product results. Respect `ffmpeg -buildconf` and the project's release-license audit; a GPL-enabled benchmark executable **must not be silently bundled** in an Apache-branded release.

Assess rate–distortion using [VMAF v1's](https://github.com/Netflix/vmaf/blob/master/resource/doc/models_v1.md) correct display/viewing model (standard 1080p vs phone vs 4K), SSIM/PSNR where meaningful, and human review. Align reference/encoded frame rate, scaling and timestamps; document VMAF model version. For HDR tone-map compare in a properly matched domain and inspect colors/highlights visually; a single scalar score is insufficient.

Use a performance/quality/storage Pareto chart. Establish *per-hardware* defaults; do not declare that AV1 or any hardware encoder is unconditionally better.

### P-04: Hardware-native default vs unified Tauri challenger (head-to-head)

Use the **same media hashes, server, playback profiles, network impairment, display/audio route and physical Android hardware** to compare:

- **Selected baseline:** React Native + native Kotlin Media3 with `SurfaceView`, actual hardware `MediaCodec` and `MediaSessionService` when needed.
- **Challenger:** Tauri 2 + an audited native Media3 plugin such as the [0.4 `tauri-video-plugin`](https://github.com/get-air/tauri-video-plugin), where a reproducible target APK and equivalent decode path can be achieved. A browser-only Tauri/WebView playback path is a separate baseline, **not** presumed equal to Media3.
- **Windows:** Tauri/React DOM + native GPU-player vs the same React DOM with HTML/Shaka under WebView2 and in Chrome/Edge. Qualify D3D11/DXVA, texture copies, overlay transparency, HDR and audio route, not just decoder start.

Gather first presented frame p50/p95, seek latency, dropped frames, copy operations and decoder identity, 60-minute sustained 4K render, phone whole-device energy/temperature, TV input navigation responsiveness, audio passthrough, HDR, subtitles, PiP, offline, secure session handling and maintenance/CI dependency cost.

**Precommitted rule:** React Native/Media3 remains the mobile/TV architecture unless the unified Tauri challenger **passes every must-have feature/security gate**, is no worse for QoE, decode correctness or power on a representative matrix (accounting for measurement uncertainty), and measurably reduces long-term ownership cost. Do not decide based on framework download size or a plugin readme's FPS claims. Reference [performance architecture](CLIENT_PERFORMANCE_ARCHITECTURE.md).

### P-05: Packaged-client privilege and transport security

**Windows:** [Tauri 2.11.1](https://v2.tauri.app/release/tauri/v2.11.1/) fixed remote-origin IPC issues; [Tauri 2.12](https://v2.tauri.app/release/tauri/v2.12.0/) provides navigation-scope controls; HTTP plugin [2.7+](https://v2.tauri.app/release/http/v2.7.0/) supports opt-in `scopeRedirects`. Exercise browser fetch versus optional privileged native HTTP, local-origin spoofing, untrusted remote HTML, 302/307/308 redirects, DNS rebinding, loopback/private/cloud-metadata IPs, malicious subtitle/artwork URLs and invalid TLS. All disallowed operations must fail closed.

**Android/TV:** Exercise the actual React Native/Kotlin/Media3 URL-handling path with malicious deep links, QR/server identifiers, network redirects, invalid/user-installed certificates, profile switching and revoked playback tickets. Include background media sessions, PiP, offline files and `MediaSession` privacy. Android launch/update and data migrations must preserve only authorized data; the **Tauri Android Movies directory** regression applies only to the optional Tauri challenger, not to production RN APKs. See [security model](SECURITY_MODEL.md).

### P-06: End-to-end QoE **and energy**

**Research:** The [2025 ACM TOMM review](https://athena.itec.aau.at/2025/03/acm-tomm-http-adaptive-streaming-a-review-on-current-advances-and-future-challenges/) emphasizes adaptive playback, QoE and energy; the [2025 GPU encoder study](https://arxiv.org/abs/2511.18686) compares rate–distortion, throughput and electricity on selected hardware. Neither supplies our system's figures.

For the same source hash and network trace, compare direct file/Ranges, remuxed HLS, audio-only conversion, software H.264 and hardware H.264/HEVC/AV1 on qualified GPUs, **across browser/Shaka, native Android Media3 and Windows native players**. Separate client energy from server energy; transcoding acceleration can increase GPU watts while reducing whole-system work. Measure: TTFF/TTFA, 1-minute and full-title stall rate, seek p50/p95, track-switch errors, profile rebuffer adaptation, GB of bytes wasted, client average/peak watts or energy proxy, server idle-adjusted watt-hours per playback, thermal throttling and encoder real-time factor. Run the same tests once after idle/cold cache and once after warmed cache. Report all excluded devices, dropped runs and thermal sensor availability. A source-unique filename, exact FFmpeg build and GPU driver are mandatory for each comparison; GPU generations cannot be combined into a single universal winner.

Use VMAF v1 offline with the **correct consumer/phone/4K model**, logged per-sample model and no direct cross-model score comparison; its consumer 4K model can exceed 100. Use HDR visual checks after correct gamut/transfer-function matching, plus SSIM and human review. A single VMAF number is not sufficient for a release decision. **Pre-register** a criterion before experiments, e.g. recommend acceleration only if it meets real-time output, perceptual-equivalence criteria, latency, power and legal packaging requirements on the target server class.

### P-07: Android SurfaceView, tunneled video and audio offload

Research baseline: [Google Media3 power guidance](https://developer.android.com/media/media3/exoplayer/battery-consumption) reports **up to 30% higher total playback power with `TextureView` on some devices**; this is **not** a result measured by this project. [Surface guide](https://developer.android.com/media/media3/ui/surface) recommends `SurfaceView` for lower power and improved frame timing.

- On the **same device and video codec** compare `PlayerView.surface_type=surface_view` with `texture_view`, separately controlling screen brightness, audio volume/route, network, charging, frame rate, heat and player/Media3 version. Measure whole-device watts/battery and dropped frames; test overlays/subtitle UI for both surfaces.
- On **each actual Android TV model**, compare tunneling enabled/disabled, record whether tunneling actually engaged, and validate HDR, subtitle composition, audio switching, seeks and video reliability; leave tunneling off unless device/stream-specific measurements justify it.
- For screen-off music, compare ExoPlayer regular audio path against **actual activated audio offload** for a representative supported route/codec; also test crossfade/gapless/ReplayGain constraints because offload changes available DSP effects.
- Collect `adb shell dumpsys media.metrics`, MediaCodec/Media3 `AnalyticsListener` event logs, Android `Perfetto` traces, `dumpsys gfxinfo`/FrameTimeline, appropriate Android power instrumentation and native app memory. Log both **configured** and **observed** decoder/output routes. Define privacy-safe opt-in reporting; avoid production upload of raw device identifiers or titles.

### P-08: Multi-stream server GPU scheduling and GPU frame-copy budget

Run 1/2/3/4+ live streams, mixing remux, 1080p SDR, 4K HDR tone map, subtitle burn-in and background library scans. Compare CPU encoding against available hardware QSV/VA-API/NVENC/AMF paths and zero-copy vs copy-back operations where supported; record total-system watts, decoder + encoder fps, VRAM, upload/download, startup/rebuffer, thermal throttling, quality metrics and license/build constraints. Prove session quotas and priority mean a new transcode cannot stall existing direct streams or cause unbounded CPU fallback. Mark all unsupported GPUs/platforms as untested, never extrapolate per-stream benchmarks across generations.

### S-01: Catalog, API and database

### S-02: Downloads, imports and crash recovery

Mock SABnzbd completion and timeouts; optionally run a private SABnzbd test instance with synthetic NZBs. Inject a crash at each state transition: prior/post submission acknowledgment, queue/history reconcile, file-copy partial completion, checksum verified, atomic rename and metadata publication. Retry until converged. A timeout must not imply that no acquisition was accepted.

Simulate: import to full disk, missing NAS mount, symlink traversal, archive with unsafe paths, duplicate/corrupt files, read-only library and interrupted hardlink/reflink/move. Report final library integrity, not merely worker success flags.

### X-01: Shared React CI/tooling

Benchmark an actual representative repository snapshot, not a toy build: Vite 8.1 web/Windows cold install/cold build/warm build, **React Native Metro/Hermes Android and TV bundle/Gradle build**, TypeScript 7 shared/web type-check where compatible, Oxlint with/without tsgolint, Oxfmt check, and optional Oxc-native React Compiler versus stable default **on DOM only**. Record elapsed wall time, CPU/RSS, JS output size, first load and React input-to-render latency.

The Oxc React Compiler must pass Hook correctness, web visual and native TV focus, reactive state, source-map and HMR tests before being used. **Upstream** comparisons (Vite 46→6s for Linear, TS 7 8–12×, Oxlint 12–18×, experimental Oxc compiler >10× transform) are hypotheses to test here, never project results.

## 6. Security and privacy qualification

Execute the complete [security threat-model test matrix](SECURITY_MODEL.md) as well as the abbreviated gates below. A stream whose first playlist is secure but whose child fragment is public is a failed playback-security test.

Automate unauthorized requests for every protected object type: library, title, search autocomplete, artwork, people/credits, public counts, playback plans, master/child HLS manifests, init/fragment, thumbnail sprite, subtitle fonts, downloads, events, TV activation, cast/server discovery data and diagnostic exports.

Run each test as **anonymous**, normal unauthorized profile, adult account *locked*, adult account *unlocked*, revoked device, expired playback ticket and post-profile-switch client. Test proxy cache headers, browser/Service Worker cache, Tauri **Windows** asset-origin separation and RN secure credential/native HTTP boundaries, `Referer` handling, server log redaction and OS now-playing leakage. Lock and revoke while playback is already buffered: validate subsequent network fetches fail, and explicitly document unavoidable bytes already delivered.

Pairing security tests include forged mDNS identities, an identical claimed `server_id` on a different TLS origin, QR replay, expired/guessed device codes, login CSRF, origin redirects, certificate changes, tokens issued across two configured servers, and VPN/LAN address changes. See [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628.html) and [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).

## 7. Test tools and example commands (proposed)

Suggested tools: Rust `cargo test`, `cargo nextest`, `criterion` for carefully scoped Rust hot paths; Playwright for DOM/control/accessibility; Android Espresso/Gradle instrumentation on **real phone and TV**, `Perfetto` and Media3 analytics; ffprobe/FFmpeg plus libvmaf for output verification; PostgreSQL `EXPLAIN`; open-source HTTP load-generation tooling; and Linux network emulation. Pin these in the eventual repository. **No benchmark harness, fixture set, Docker image or CLI below has been implemented for this project yet.**

```bash
# Example inspection commands for a legally obtained local fixture:
ffprobe -v error -show_format -show_streams -of json "/path/to/legal-fixture.mkv"
ffmpeg -hide_banner -version
ffmpeg -hide_banner -buildconf

# Hypothetical development harness names, to implement later:
# pnpm bench:browser
# cargo bench -p media-bench
# ./scripts/benchmark-transcode.sh --matrix bench/hardware.yaml
# ./scripts/benchmark-network.sh --profile remote-12mbps
```

A benchmark report that omits hardware, files, output bit rate, codec configuration, initial cache state, retries, failed trials or model versions must be flagged **non-reproducible** rather than exported as a performance claim.

## 8. Reporting template

Every release should publish a short **Compatibility & Performance** appendix, e.g.:

```text
Date and commit:
Server hardware / Linux and driver versions:
Client platform / WebView version:
Media fixture hash and codec details:
Transport path: direct | remux | audio-only | transcode
Encoder output and parameters:
Network conditions and proxy topology:
Cold / warm runs:
Failures / retries / unsupported cases:
p50/p95 startup, p50/p95 seek, rebuffer, dropped frames:
CPU/RAM/GPU load and active sessions:
Quality comparison method (when encoded):
Open issues and recommendation:
```

Never publish partial results as “fastest media player,” “all formats supported,” “HDR supported on Android TV,” or “zero-latency seeking.” Claims must be limited to the tested configuration and date.
