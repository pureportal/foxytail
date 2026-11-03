# Performance-first client architecture — decision and qualification (2026-10-11)

[Product specification](PRODUCT_SPECIFICATION.md) · [Architecture decisions](ARCHITECTURE_DECISIONS.md) · [Benchmarks](BENCHMARKING.md) · [Research](TECHNICAL_RESEARCH_2026.md) · [Security model](SECURITY_MODEL.md)

> **Decision status:** accepted **for implementation planning**, not measured or shipped. All latency, memory, energy, decoder and codec assertions about *Media Platform* are hypotheses until tested on physical hardware. Upstream/vendor figures are explicitly labeled. No one decoder/runtime provides identical codec, Dolby, HDR, passthrough, subtitle or driver support across operating systems.

## Executive decision

**Use React on every user-facing client, but do not demand one DOM UI renderer or playback engine.**

- **Web/PWA:** React DOM 19.3, Vite 8.1/Oxc/Rolldown, Tailwind 4, shadcn/ui; `HTMLMediaElement` and Shaka HLS where necessary.
- **Windows:** same React DOM/Vite bundle packaged with security-patched Tauri 2.12. **Design for a qualified native D3D11-assisted playback path from the beginning** (libmpv candidate with documented licensing review, or a demonstrably adequate Windows native/Media Foundation alternative). Browser player is fallback for compatible media; native compositor integration, DPI, overlay, HDR, frame pacing and audio passthrough are **release gates**.
- **Android phone/tablet:** **React Native New Architecture (Fabric/Hermes V1)** with Android's **Media3/ExoPlayer** as the default video and music playback service, rendered on `SurfaceView` when possible. A thin, testable Kotlin native component/module owns actual player lifecycle and metrics. `react-native-video` **v6 stable** or Expo `expo-video` can be evaluated as bridges, not guaranteed to expose all features; v7 remained **beta** at research cutoff.
- **Android TV:** same **React Native TV Android codebase** (`react-native-tvos`), dedicated remote-first screens and focus behavior, **Media3 on `SurfaceView`**. Provide a separate launcher/banner/manifest and APK. Validate D-pad/focus, frame cadence, audio capabilities, HDR, 4K bitrate and real devices.
- **Backend:** Rust + PostgreSQL controls sessions/authorization and runs FFmpeg workers. Prefer original direct playback and compatible remux before any encode, use and monitor available server hardware encoders only when necessary.

**The shared contract is API + domain + state + headless presentation + design tokens + player control API.** The rendered UI is shared selectively: React DOM web/Windows and React Native phone/TV have different primitive and surface semantics. A `packages/ui-common` may contain tested universal card/layout primitives; platform-specific `.web.tsx`, `.native.tsx`, and TV components are acceptable and explicitly budgeted. Do **not** assume shadcn DOM components mount in React Native. The architecture is shared, not duplicated product behavior, and it prioritizes playback and TV usability over a theoretical 100% component-reuse number.

## Why this decision

1. **The decoder is below React.** Neither React Native nor Tauri directly accelerates HEVC/AV1 decode. Decoder hardware, output route, and surface determine the practical result. React Native is selected for Android because it cleanly hosts native `Media3`, `MediaSessionService`, device/remote input and first-party profiling—not because a JS rendering framework has a faster codec.
2. **Surface choice has measured energy impact in Android's own guidance.** Google's [Media3 battery-consumption guide](https://developer.android.com/media/media3/exoplayer/battery-consumption) warns that `TextureView` can draw **up to 30% more total playback power on some devices** than `SurfaceView` (not on all devices, not necessarily 30% for this project). Its [surface guide](https://developer.android.com/media/media3/ui/surface) also lists improved frame timing and HDR benefits. Use `SurfaceView` by default, `TextureView` only when overlays/transforms have a demonstrated need, and remeasure on target devices.
3. **TV-native navigation matters.** [`react-native-tvos`](https://github.com/react-native-tvos/react-native-tvos) implements remote focus events, `TVFocusGuideView` and focus recovery, while Tauri Android TV is not a dedicated qualified product target. A TV fork is a maintenance dependency; test regressions before upgrading.
4. **RN is not a guarantee of higher overall app performance.** The [React Native performance guide](https://reactnative.dev/docs/performance.html) discusses JS and UI frame budgets, and [Shopify's September 2026 experience](https://shopify.engineering/back-to-native) demonstrates ongoing native/platform optimization overhead. We must profile lists, artwork decoding, animations, memory, and remote-to-frame response. It is still our chosen compromise for shared Android+TV features with explicit native playback.
5. **One unified Tauri native-video plugin now exists, but maturity is insufficient for a baseline assumption.** [`get-air/tauri-video-plugin`](https://github.com/get-air/tauri-video-plugin) 0.4 claims Android Media3 and Windows GStreamer/D3D11/WebView TextureStream integration, under MIT/Apache-2.0. At review it had a small repository/history and no independent compatibility or hardware energy benchmarks. Put it in the **challenger spike**, not core dependency. If it passes the same tests, reconsider UI-unification cost with empirical evidence.
6. **Avoid experimental dependency locking.** [`react-native-video` v7](https://docs.thewidlarzgroup.com/react-native-video/docs/v7/fundamentals/intro/) is beta; the repository's status table lists TV support as TODO. [`NativeWind` v5](https://www.nativewind.dev/v5) is a Tailwind 4 release candidate and *not recommended for production* as of 2026-10-11. Do not make either a launch prerequisite.

## October 2026 framework/version matrix

| Component | Verified option | Decision |
| --- | --- | --- |
| Android/TV React Native | RN **0.87.1** active; [`react-native-tvos 0.87.1-1`](https://github.com/react-native-tvos/react-native-tvos/releases) stable released September 2026 | Start with this **compatible pair** in a standalone React Native Community CLI build; pin the exact tested patch. `0.88` was prerelease/not due for stable release until October 12. |
| React runtime | RN 0.87 line uses its pinned React **19.2.3**; web may use React **19.3** | Respect each renderer's peer dependencies. Shared packages must not ship a second React copy; do not force web's newer React into RN. |
| Android native runtime | Media3 **1.11** available as of August 2026 | Pin a tested patch and all Media3 artifacts to the same version; use MediaCodec/ExoPlayer, optional `MediaSessionService`, and platform telemetry. [Google's 1.11 announcement](https://android-developers.googleblog.com/2026/08/media3-1-11-whats-new.html). |
| Native toolchain | RN 0.87: Node 22+, Android Gradle Plugin 9, Kotlin 2.0+ | Pin JDK/Gradle/AGP/Kotlin and Android SDK in CI; source is [RN 0.87 release](https://reactnative.dev/blog/2026/08/11/react-native-0.87). |
| Expo | Expo SDK **57** maps to RN **0.86**, React 19.2; TV fork `0.86-stable` | **Optional alternate** if CNG/plugins reduce maintenance; do not mix Expo 57 and RN 0.87 without documented upstream compatibility. [Official Expo version matrix](https://docs.expo.dev/versions/latest/). |
| Native video library | [`react-native-video` v6](https://github.com/TheWidlarzGroup/react-native-video/releases) stable, v7 beta; `expo-video` from matched Expo SDK | Benchmark as an adapter; create direct Media3 module if missing `SurfaceView`, codec introspection, subtitle/passthrough/MediaSession behavior or diagnostics. Do not copy v7 preloading speed claims as our results. |
| Cross-platform components | React Native Web / [Tamagui](https://tamagui.dev/docs/intro/benchmarks) **candidate**, shared tokens/headless hooks default | Prototype actual layout/list performance. Tamagui's microbench (108 ms vs 106 ms RN on a specific fixture) is vendor-controlled and **not our app benchmark**. Use web-only shadcn for complex admin screens. |
| Styling | Tailwind 4 + shadcn on web; `StyleSheet`/tested tokens/Tamagui subset on RN | NativeWind v4 stable uses Tailwind **3**, v5 Tailwind **4** is prerelease: do not require common Tailwind class syntax as a condition for launching native. |
| Windows | Tauri 2.12 (WebView2) React DOM shell, native playback POC | Tauri for UI/distribution; libmpv or another native Windows player must pass D3D11 composition/HDR/track tests before it is declared default. |
| Web toolchain | Vite 8.1/Oxc, Oxlint, Oxfmt, TypeScript 7 | **Oxc/Rolldown bundle the web/Tauri apps**. Native React Native 0.87 still uses **Metro + Hermes/its required transform**; use Oxc suite for lint/format and compatible independent type checks, do not claim Metro is Oxc. |

## Architecture and ownership

```mermaid
flowchart LR
  Shared[TS packages: contracts / SDK / domain / features / design tokens / headless view-models]
  Shared --> Web[Web React DOM + Shaka / HTML media]
  Shared --> Win[Windows Tauri React DOM + GPU-native player]
  Shared --> Phone[Android React Native + Media3 SurfaceView]
  Shared --> TV[Android TV React Native TV + Media3 SurfaceView]
  Web --> API[Rust PlaybackPlan + protected media APIs]
  Win --> API
  Phone --> API
  TV --> API
  API --> Original[Original HTTP Range streams]
  API --> HLS[HLS/fMP4 remux or transcode]
  HLS --> FFmpeg[Supervised FFmpeg hardware/CPU workers]
```

**Suggested monorepo:**

```text
apps/
  web/                   # React DOM Vite SPA, static Nginx/Caddy-served assets
  windows/               # Tauri Rust shell of apps/web; native video host
  android/               # React Native Community CLI: phone/tablet + TV flavor
  server/                # Rust API, auth, playback planner, PostgreSQL
  worker/                # Rust job/FFmpeg worker (may share binary)
packages/
  contracts/             # OpenAPI 3.1 schema, playback reasons, codec/feature IDs
  sdk/                   # typed fetch/client, retries, sessions, server selection
  domain/                # catalog/request/progress workflows, pure TS
  features/              # headless hooks/use cases/view models, no DOM or RN imports
  design-tokens/         # colors, spacing, type scale, focus affordances
  ui-web/                # shadcn / Tailwind DOM controls for web + Tauri Windows
  ui-native/             # RN primitives and TV focus-aware variants
  ui-common/             # *only* demonstrated cross-renderer components
  playback-contract/     # engine interface, capability report, events, errors
  playback-web/          # HTML media / Shaka implementation
  playback-windows/      # Tauri IPC controller, **no frame transfer**
  playback-android/      # thin RN native API + Media3 implementation
native/
  android-media3/        # Kotlin SurfaceView/MediaSessionService/metrics
  windows-player/        # native Windows surface + GPU integration POC
```

No `react-native` or `@tauri-apps/*` imports in `contracts`, `domain`, `features`, or `sdk`; platform-only code is isolated by explicit package entrypoints and `*.web.tsx` / `*.native.tsx` / TV variants. Web and RN share accessibility intents, not DOM role props blindly; native focus/TV navigation must be implemented and tested appropriately.

**Example cross-platform API (illustrative):**

```ts
export interface DeviceMediaCapabilities {
  playerId: string;
  playerVersion: string;
  osVersion?: string;
  display: { width: number; height: number; refreshHz?: number; hdrTypes: string[] };
  decoders: Array<{
    codec: string; profile?: string; level?: string;
    maxWidth?: number; maxHeight?: number; maxFps?: number;
    bitDepths?: number[]; hardwareAccelerated?: boolean;
    secure?: boolean;
  }>;
  audio: { codecs: string[]; maxChannels?: number; passthroughCodecs?: string[]; outputId?: string };
  subtitles: { text: string[]; bitmap: string[]; assRendering?: 'native' | 'limited' | 'none' };
  delivery: Array<'http-range' | 'hls-fmp4' | 'hls-ts' | 'dash'>;
  network: { estimatedMbps?: number; metered?: boolean };
}
export interface PlaybackEngine {
  probe(): Promise<DeviceMediaCapabilities>;
  load(plan: PlaybackPlan): Promise<void>; // type from packages/contracts
  play(): Promise<void>;
  pause(): Promise<void>;
  seekTo(positionMs: number): Promise<void>;
  selectAudioTrack(id: string): Promise<void>;
  selectSubtitleTrack(id: string | null): Promise<void>;
  getDiagnostics(): Promise<PlaybackDiagnostics>;
  destroy(): Promise<void>;
}
```

These are **design sketches**, not stable API signatures. Capabilities are device+engine+output-route+codec-profile scoped and are often partial; combine native decoder enumeration with **known-good playback results**. An OS claiming a profile is decodable does not prove HDR presentation, frame pacing, bitstream passthrough or subtitle correctness. Never send full hardware serial numbers to the server; use minimal, permissioned capability fields and short-lived/cacheable values.

## Platform-specific performance policy

### Android/TV playback

- Native **Media3/ExoPlayer → `MediaCodec` decoder → `SurfaceView` / display**. Never read decoded frames to JS, Kotlin bitmaps, a canvas, or HTTP IPC; no JS frame-by-frame callbacks. Render at native video cadence with composed overlays; if RN overlays make `SurfaceView` impractical, redesign the overlay rather than silently replacing it with `TextureView` globally.
- Enable hardware decoders only when the selected codec **profile, level, 10-bit/HDR, width, frame rate and security requirement** match the actual device; detect software fallback from decoder name/capability and report it. Do not equate accelerated decode with compatible HDR output.
- **HDR10, HDR10+, HLG and Dolby Vision:** detect display support, sink path and device-specific requirements; output source HDR only when the complete chain is qualified, otherwise prefer alternate SDR copy or documented GPU/CPU tone mapping on the server. Test real HDR screens, not emulators. Dolby Vision proprietary extensions cannot be promised on every device.
- **Audio:** enumerate actual route (TV speakers, HDMI/eARC receiver, Bluetooth, mobile headphones). Attempt lossless/bitstream passthrough only if OS/player/sink report support; otherwise decode/downmix or audio-only server transcode with an explicit reason. Test surround channel mapping and lip sync.
- **Tunneling:** feature-flag [Media3 tunneling](https://developer.android.com/media/media3/exoplayer/track-selection) on qualified TV models. It may lower TV decode/render cost but breaks on some combinations; never enable solely from Android version.
- **Background music:** native Media3 `MediaSessionService`, audio focus, hardware media keys/headset/Bluetooth, notifications, interruption handling, and optional audio offload for long screen-off playback; test gapless compatibility and power. Do not spin a headless React loop to keep music alive.
- **Subtitles:** native selected text/bitmap formats are capability-gated. Advanced ASS/SSA typography and embedded anime fonts need real subtitle fidelity tests; when native engines cannot render the reference, provide optional subtitle-renderer integration or a documented server burn-in fallback, explaining the loss of direct play.
- **Offline:** native persistent downloads and local storage scoped per server/profile with checksums, quota, authorized expiry and eventual revocation semantics. No embedded media/server credentials in exported APKs or media filenames.

### Windows playback

- Prefer a GPU-native decode/render pipeline for codec compatibility, 4K, AV1/HEVC, subtitles and HDR when it demonstrates real benefit. Candidate: `libmpv` with D3D11VA + GPU rendering; test D3D11VA/texture-copy, CPU/GPU occupancy, output colorspace, monitor changes, fullscreen and WebView overlay z-order. [mpv manual](https://mpv.io/manual/stable/) documents multiple `hwdec` paths and notes copy-back variants.
- Render decoded frames directly by the **native player**, not over Tauri command invocations, JS arrays, per-frame base64 or WebSocket to the browser. Keep Tauri WebView2 for controls/search. Native surface and DOM stacking/HDR correctness are unresolved engineering gates, not assured properties of Tauri.
- `get-air/tauri-video-plugin` 0.4 (GStreamer/D3D11 textures into WebView2) is a candidate spike. Validate its security model, third-party native binaries/licensing, packaging, CPU/frame copies, overlay behavior and HDR before adoption. Prefer a well-audited integration over a brand-new dependency if results are similar.
- Default to native playback for **qualified** media/device combinations; retain normal HTML/Shaka fallback and server conversion for unsupported combinations, with testable diagnostics.

### Web playback

- Original file plus correct `HEAD`/HTTP `Range` when all streams are compatible; Shaka + HLS/fMP4 when not. Probe `MediaCapabilities.decodingInfo`, actual player errors, `MediaSource.isTypeSupported`, display capabilities, and network. [`decodingInfo()`](https://developer.mozilla.org/en-US/docs/Web/API/MediaCapabilities/decodingInfo) offers `supported`, `smooth`, `powerEfficient` **estimates**, not a promise: some browsers initially report optimistic values until playback statistics exist.
- Run video playback in the GPU-capable browser media pipeline. Avoid JS/WASM software video decode as a general compatibility escape hatch; do not upload decoded frames to Canvas unless implementing a specialized renderer with a measured need.
- Use [`getVideoPlaybackQuality`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/getVideoPlaybackQuality) where supported, with privacy-safe aggregated metrics.

## Server hardware efficiency: minimize work before accelerating work

Rank workload from cheapest acceptable to most expensive:

1. **Stored compatible version/direct play:** bounded async file streaming/zero unnecessary copies; OS page cache and reverse-proxy backpressure; correct byte ranges; unchanged source video/audio quality.
2. **Container-only remux:** CPU-light FFmpeg stream copy; deterministic timebase and track/keyframe validation. Cache init/segment outputs where useful; preserve source HDR and audio metadata.
3. **Video copy + audio conversion:** preserve video bitstream; convert only selected audio for route compatibility, accounting for subtitle track/container constraints.
4. **Decode/tone map/resize/encode:** only after a documented incompatibility, congestion/bandwidth policy, or explicit user request. GPU selection based on **tested** throughput, quality and power **per target stream**, not GPU brand.

**Hardware worker planner:** discover GPUs and available FFmpeg decoders/encoders/filters at startup; probe a tiny sample and capture `-buildconf`, driver/device id (admin-only), hardware-memory quota and per-session fps. Rank VA-API/QSV/NVENC/AMF/etc only if available under this OS and build. Prefer zero-copy decode→scale/tone-map→encode paths when legal and supported; penalize GPU↔CPU frame transfers; bound VRAM, GPU sessions, thermal pressure, CPU and disk I/O; allow one stream to fall back without degrading existing sessions. GPU path availability is not a promise of quality or universal codec support. See [FFmpeg hardware docs](https://ffmpeg.org/ffmpeg.html), [Jellyfin hardware guidance](https://jellyfin.org/docs/general/post-install/transcoding/hardware-acceleration/) and [encoder benchmarking](BENCHMARKING.md).

Cache keys include source content version/hash, tracks, render options, dimensions, output codec/profile/bit depth/HDR, segment ladder, toolchain versions, and **authorization scope or cache isolation**. A cache hit must never bypass protected-library access checks. Pre-generate artwork/waveforms/optional alternate versions during low-priority windows only when a quota/policy makes them cheaper than repeated live transcodes. Distinguish NAS disk reads, network reads, GPU copy operations and transcode work in dashboard diagnostics.

## Hardware-in-the-loop experiments (must run before release)

At minimum evaluate low-powered Android TV (4K), mainstream Android TV/streamer (4K HDR), mid-range phone on battery, Windows integrated-GPU laptop, Windows discrete-GPU system, Chrome/Edge/Firefox browser, and an integrated-GPU self-hosted server. Device models/OS/driver/monitor/receiver must be recorded with results; emulators are useful for CI but **do not** validate media performance.

| Experiment | Candidate A | Candidate B | Primary measurements | Decision rule |
| --- | --- | --- | --- | --- |
| Android/TV full playback | Media3 SurfaceView via RN | Same content via Tauri WebView HTML/Shaka | Hardware/software decode, p95 first frame/seek, missed/dropped frames, power, memory, HDR/audio/subtitle parity | Keep RN baseline unless Tauri alternative passes **every** required feature and demonstrates comparable or better overall QoE/power and lower maintenance cost. |
| Android surface | Media3 SurfaceView | Media3 TextureView | Whole-device watts or battery current, frame pacing, overlay behavior | `SurfaceView` baseline; opt-in TextureView only for known-good device/use-case. |
| Windows | GPU-native render path | Tauri WebView2 HTML media | Direct-play %, HDR, 10-bit, subtitle fidelity, CPU/GPU/dropped frames, overlay correctness | Prefer native only when verified; keep HTML fallback. |
| RN UI | RN TV optimized lists (e.g. FlashList v2 qualified) | FlatList/plain React native | p95 D-pad-to-visual feedback, long-list blank cells, cold startup, idle memory, scroll FPS | Choose lower measured cost; don't interpret vendor microbench as app proof. |
| 4K codec | Direct/compatible HEVC or AV1 | H.264 or downscaled transcode | decoder name, output HDR, bandwidth, startup, buffering, watts, server joules/viewing hour | Select a **verified hardware-decoded** source if smooth; prefer existing SDR/1080p variant if it meets user quality policy. |
| Audio | Media3 offload/passthrough eligible | Normal PCM output | watts, format/channels on sink, gapless seams, A/V sync | Enable offload/tunneling only for qualified hardware routes. |
| Server transcode | FFmpeg CPU | Qualified GPU hardware path | real-time factor, p95 first frame, VMAF/model, quality/rate, CPU/GPU RAM/watts, joules/min output, max concurrent sessions | Hardware wins only if it passes quality and **combined latency/energy/capacity** policy; a nominal fps win alone is insufficient. |

Performance acceptance criteria are **project proposals**, not results:

- **No unintended client software-decoding for required 4K scenarios**; every fallback must be explained, not silent. Respect underpowered devices and codec limits rather than blocking all low-end installations.
- On controlled local network / warm source / known device: p95 play-to-first-frame **≤2.0s** for direct play; p95 seek-to-first-correct-frame **≤1.0s**; normal playback rebuffer time **≤0.5%**, **with per-device fixture and sample count published**. They are *aspirational*, not universal SLAs for remote networks.
- Target smooth **23.976/24/25/30/50/60 fps** streams at their intended cadence; use time-window histograms and reported decoder counters, not JavaScript render-loop FPS as a substitute for video quality.
- Benchmark total device energy and thermal throttling across at least a 15–30 minute steady-state segment; sample idle/display-off/background music separately, repeat warm/cold runs, and account for screen brightness and network activity.
- Transcode at **≥1.25× real time** for a declared fixture/profile **with headroom**, while preserving an interactive playback capacity pool. Qualify HDR tone mapping independently.
- Publishing claims requires raw fixtures, versions, measurement setup, units, medians/p95/CI, pass/fail and known failure matrix. No fabricated percentages or inferred user-device compatibility.

The formal [benchmark protocol](BENCHMARKING.md) defines the benchmark artifact and per-class release gates. TV player qualification, native surface lifecycle, audio offload and HDMI HDR/bitstream route are **phase-zero blockers** for the relevant device class. Further integrations may be shipped without those optional features, but documentation must describe the limitation.

## License, distribution and privacy

- **Apache-2.0 applies to the project's original code**. AndroidX Media3 itself uses Apache-2.0-licensed source; still inspect *all* transitive binary/codec components. [`libmpv` is GPL by default with LGPL-compatible build options subject to actual configure/build](https://github.com/mpv-player/mpv/blob/master/Copyright); no default shipment before full audit. Licensing terms follow binary composition, not merely npm/Rust source declarations.
- Direct-sideload Android and TV APKs on GitHub Releases, signed with a stable release identity; Windows signed installers; independently signed Docker/OCI artifacts where available. No Google Play step. Run security tests on native URL/QR handling, secure storage, Media3 HTTP headers, notification metadata, offline permissions, and protected-library lock/unlock.
- Protected content must **not** appear in Android's `MediaSession`/lock-screen metadata, artwork cache, HDMI casting intents, native error messages, logs, crash reports, OS recents previews, or uncontrolled thumbnails when locked. Lock/revocation cancels active native sessions and releases the decoder/audio session as policy demands.
- Authentication tokens to native players are **short-lived and scoped to a stream**; HTTP redirects obey origin policy, never forwarded to arbitrary hosts. QR codes contain no permanent secrets; local discovery isn't authentication. Never load a user's chosen server as privileged Tauri UI code.

## Revisit triggers

- A thoroughly audited **Tauri Media3 + native SurfaceView** Android/TV prototype passes all codec/focus/audio/offline/energy tests on our required physical-device matrix and reduces supported code/maintenance enough to justify returning to a unified DOM UI. This **may** happen: performance comes from Media3, not the UI framework.
- Real data shows React Native TV UI latency, RAM, startup or focus stability is materially worse than the viable Tauri/WebView alternative despite optimizations: keep native Media3, reconsider the UI layer or move TV navigation surfaces to Kotlin Compose if necessary.
- Windows renderer fails safe WebView/native surface composition or libmpv redistribution: use a different qualified native video host, a dedicated native video window, or restrict supported profiles explicitly; **never** fake hardware decoding.
- An officially maintained RN video library reaches stable release with the needed Media3 `SurfaceView`, route, telemetry and TV feature parity: replace custom modules only after test parity.

## Primary evidence and strength

- **A — official documented performance guidance:** [Android Media3 battery and surface](https://developer.android.com/media/media3/exoplayer/battery-consumption); [Android Media3 surfaces](https://developer.android.com/media/media3/ui/surface); [supported formats and HDR](https://developer.android.com/media/media3/exoplayer/supported-formats); [track selection/offload/tunneling](https://developer.android.com/media/media3/exoplayer/track-selection).
- **B — official releases and integration docs:** [RN 0.87](https://reactnative.dev/blog/2026/08/11/react-native-0.87); [react-native-tvos releases](https://github.com/react-native-tvos/react-native-tvos/releases); [Expo matrix](https://docs.expo.dev/versions/latest/); [RN TV guidance](https://github.com/react-native-tvos/react-native-tvos); [Media3 1.11](https://android-developers.googleblog.com/2026/08/media3-1-11-whats-new.html); [React Native performance](https://reactnative.dev/docs/performance.html).
- **C — upstream/vendor benchmarks or unsettled candidates:** [FlashList v2 and up-to-50%-less blank area on Shopify's workload](https://shopify.engineering/flashlist-v2); [Tamagui small render microbench](https://tamagui.dev/docs/intro/benchmarks); [react-native-video v7 beta](https://docs.thewidlarzgroup.com/react-native-video/docs/v7/fundamentals/intro/); [native Tauri video plugin v0.4](https://github.com/get-air/tauri-video-plugin). None is independent proof about this application's playback throughput.
- **D — experience report and research context:** [Shopify re-evaluates React Native (2026)](https://shopify.engineering/back-to-native); [GPU hardware-encoder comparisons, November 2025 preprint](https://arxiv.org/abs/2511.18686); [HTTP adaptive-streaming QoE/energy review, ACM 2025](https://athena.itec.aau.at/2025/03/acm-tomm-http-adaptive-streaming-a-review-on-current-advances-and-future-challenges/).
