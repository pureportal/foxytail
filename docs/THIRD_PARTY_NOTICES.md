# Third-party notices

Foxytail's Apache-2.0 license applies to its authored source. It does not replace dependency licenses, provider terms, media rights, or trademarks. Release artifacts still require a complete dependency and binary license audit.

## LAN discovery

The server announcer and Windows discovery client use `mdns-sd` 0.21.6 under Apache-2.0 or MIT, `if-addrs` 0.15.0 under MIT or BSD-3-Clause, `socket-pktinfo` 0.4.1 under MIT, `flume` 0.12.0 under Apache-2.0 or MIT and `spin` 0.9.9 under MIT. Their exact upstream [MIT notices](../licenses/discovery/) are included in the server image and Windows resources. Android uses the platform's Network Service Discovery API.

## Android safe areas

`react-native-safe-area-context` 5.10.1 is Copyright (c) 2019 Th3rd Wave and distributed under the [MIT license](licenses/react-native-safe-area-context-LICENSE.txt). The license is bundled in Android APK assets.

## React Native TV

React Native TV 0.87.1-1 and its virtualized list package use the [MIT license](licenses/react-native-tvos-LICENSE.txt), Copyright (c) Meta Platforms, Inc. and affiliates. The license is bundled in Android APK assets. A [pinned list-layout patch](../patches/@react-native-tvos__virtualized-lists@0.87.1-1.patch) applies the list's layout to its TV focus wrapper and retains the inner scroll inversion transform.

## Inter typeface

Android and Android TV bundle the Inter 4.1 typeface, Copyright (c) 2016 The Inter Project Authors, under the [SIL Open Font License 1.1](licenses/inter-OFL.txt). The bundled weights are subset to Latin, Greek and Cyrillic. The license is bundled in Android APK assets.

## Windows activation links

The Windows client uses `tauri-plugin-opener` 2.7.2 under [MIT](../apps/windows/src-tauri/licenses/tauri-plugin-opener-2.7.2-LICENSE_MIT.txt) or [Apache-2.0](../apps/windows/src-tauri/licenses/tauri-plugin-opener-2.7.2-LICENSE_APACHE-2.0.txt), and its `open` 5.4.4 dependency under [MIT](../apps/windows/src-tauri/licenses/open-5.4.4-LICENSE.md.txt). These exact upstream notices are included in Windows installer resources. The application's activation command validates its HTTPS route and public device code before calling the [Rust opener API](https://v2.tauri.app/plugin/opener/).

## Native QR codes

Android and Android TV use ZXing core 3.5.4 under its [upstream license](licenses/zxing-LICENSE.txt) and [notice](licenses/zxing-NOTICE.txt). The phone camera uses AndroidX CameraX 1.6.2 under [Apache-2.0](licenses/camerax-APACHE.txt). These license files are bundled in APK assets. CameraX dependencies and the scanner activity are restricted to the phone flavor.

## Filesystem notifications

The server uses `notify` 8.2.0 under [CC0](licenses/notify-CC0.txt). Its `notify-types` 2.1.0 dependency is dual-licensed under [MIT](licenses/notify-types-MIT.txt) and [Apache-2.0](licenses/notify-types-APACHE.txt). These notices are included in the server image.

## PostgreSQL driver

The server uses SQLx 0.9.0 with a [vendored PostgreSQL driver patch](../vendor/sqlx-postgres/README.foxytail.md). The published release can return an open transaction to the pool after cancelled BEGIN. The patch also prevents cancelled SAVEPOINT from discarding outer work through duplicate rollback guards. The vendor directory records the original crate checksum and changes. SQLx is dual-licensed under [MIT](licenses/sqlx-MIT.txt) and [Apache-2.0](licenses/sqlx-APACHE.txt); both notices are included in the server image. Cargo's lockfile pins the complete dependency graph.

## Test FFmpeg

`scripts/build-test-ffmpeg.sh` builds checksum-pinned FFmpeg 9.0.2 with GPL-enabled libx264 for synthetic video fixtures, plus OpenH264 and zimg for software-encoding tests. It installs FFmpeg's GPL notices with those test tools. The production server image uses its separate LGPL configuration; its build does not include libx264.

## Server FFmpeg codecs

The server image links FFmpeg against Debian's OpenH264 (BSD-2-Clause) for software H.264 encoding and zimg (WTFPL) for HDR tone mapping. Their Debian copyright files are installed under `/usr/share/doc/libopenh264-7/` and `/usr/share/doc/libzimg2/`. Qualifying a test tool does not establish the licensing or hardware qualification of a release artifact.

## TMDB

The unmodified blue short TMDB logo in `apps/web/public/tmdb.svg` was obtained from the [TMDB developer documentation](https://developer.themoviedb.org/docs/faq), which serves [this SVG](https://files.readme.io/29c6fee-blue_short.svg). Its SHA-256 is `4698ff4b3cf7244ae04c08866c59bf86602cbe21bffe7ac72a4ddfe44552fcb9`. The logo remains TMDB's mark and is used under its [attribution and branding requirements](https://www.themoviedb.org/about/logos-attribution); it is not licensed as Foxytail source.

The Android/TV renderer uses `apps/android/src/assets/tmdb.png`, a transparent 512 × 67 rasterization of the same logo with its aspect ratio preserved. Its SHA-256 is `a2cefb8a68791bbb3821505596704d1564866009e99864cf5bf2893647ac2aaa`.

Credits display the logo and required notice when TMDB is configured or its metadata or selected artwork remains in the catalog. TMDB's [API terms](https://www.themoviedb.org/api-terms-of-use) govern data use. Commercial use requires the appropriate provider agreement.

## MusicBrainz and AniList

[MusicBrainz data licenses](https://musicbrainz.org/doc/About/Data_License) distinguish its core and supplementary data. Operators supply a contact email or HTTPS contact URL for the API User-Agent. Limits are coordinated across workers and integrations using the same host.

The optional AniList adapter is subject to [AniList's terms](https://docs.anilist.co/guide/terms-of-use), including restrictions on competing services, mass collection, and commercial use. Foxytail fetches explicitly selected identities; no bulk collection or list synchronization is enabled.

Selected MusicBrainz release and release-group covers are retrieved through [Cover Art Archive](https://musicbrainz.org/doc/Cover_Art_Archive). Cover images retain their owners' rights; Foxytail's source license does not license those images. Credits retain the provider and originating release page while the selected image remains stored.

Provider response caching is disabled by default. An administrator can configure a duration permitted by the provider's terms; HTTP cache restrictions can shorten or disable it. Imported catalog metadata, selected artwork snapshots and their provenance are separate from the temporary response cache. Image responses prohibiting storage are rejected.

## AI providers

AI connections are optional. Codex CLI, Claude Code and GitHub Copilot CLI are not bundled: when an administrator connects one, the worker downloads that vendor's official npm platform package, pinned by version and SHA-512 integrity, and runs it under a separate home directory in the data folder. OpenRouter connects through OpenRouter's own sign-in page, which returns an API key for the administrator's OpenRouter account to Foxytail. Each tool and the OpenAI, Anthropic and OpenRouter APIs remain subject to their vendors' licenses and terms, including any limits on automated use of personal subscriptions. Providers that support it may search the web while answering; the searches run at the provider. Autopilot sends a requested movie's title, alternative titles, year, runtime and library section, plus the release name and the downloaded files' names, sizes, durations and embedded titles. When searches for a request find nothing usable, it sends the request's title, original title, language, year, overview and library section with the names of the releases that were found, to look up other names the title is released under. The book reader sends the title, authors and the text a reader selects with its paragraph; summaries and questions send the book's text up to the reading position, at most about 180,000 characters. Requests in protected sections, such as adult and hentai, are sent like any other request; the book reader and recommendations send nothing from protected libraries.
