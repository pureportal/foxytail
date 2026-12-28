# Native tests

## Installed app

Build the selected flavor's debug application and instrumentation APKs with `FOXYTAIL_NATIVE_TEST_CA`, set `NATIVE_TEST_SERIAL`, `NATIVE_APP_FLAVOR=phone` or `tv` and the native HTTPS settings below, then run `pnpm test:native:app` on a dedicated, booted AVD. The runner clears that application's data.

The cases cover the video player, choosing Home rows, the inbox, Coming up, a phone system notification and controlling a TV from a phone. Set `NATIVE_APP_TESTS` to comma-separated `Class#method` names to run a selection. Results live under `test-results/native-installed-app`.

## Installed LAN discovery

Build the selected flavor's debug application and instrumentation APKs with `FOXYTAIL_NATIVE_TEST_CA`, configure the native HTTPS settings below and set `NATIVE_TEST_SERIAL` plus `NATIVE_DISCOVERY_FLAVOR=phone` or `tv`. Run `pnpm test:native:discovery` on a dedicated, booted Foxytail AVD; the runner clears that application's data before each case.

The four cases register a real Android DNS-SD service, select its result without contacting or saving the candidate, then connect through verified HTTPS and explicit device consent; reject a forged advertised installation ID before pairing/storage; omit conflicting advertisements without choosing an identity; and cancel/background a search before starting another. The runner selects fresh local HTTPS ports so cached advertisements from another fixture cannot represent the new installation. The supplied PostgreSQL/Redis services and actual Keystore grant are checked by the host. Each instrumentation case has a two-minute limit. Set `NATIVE_DISCOVERY_TESTS` to exact method names, separated by commas, for a focused rerun. Results, APK hashes and failure diagnostics live under `test-results/native-discovery`. These emulator registrations do not qualify cross-LAN multicast, routers/VLANs, physical devices or API 37 permissions.

The packaged Windows HTTPS credential runner also starts the real Rust announcer on loopback and selects it through the actual native chooser before its consent/renewal/replay checks. It requires a current server executable as well as the Windows executable, the native HTTPS variables and standard-user execution. Loopback discovery does not qualify other network interfaces.

## Installed credential renewal

Build the selected flavor's debug application and instrumentation APKs with `FOXYTAIL_NATIVE_TEST_CA`, set `NATIVE_TEST_SERIAL`, `NATIVE_REFRESH_FLAVOR=phone` or `tv` and the native HTTPS settings below, then run `pnpm test:native:credentials`. Use a dedicated, booted Foxytail AVD; the runner clears that application's data and refuses another project's AVD.

The three cases obtain explicit device consent, expire access while the interface is in the background and call the production native `PlaybackApi`, then force-stop/relaunch with expired access and finally replay a retired refresh credential. The runner verifies actual PostgreSQL/Redis session state, matching access/refresh digests, Keystore replacement, preserved scope and credential removal followed by new consent. Request markers contain only IDs and hashes; the replay credential stays in runner memory. Each instrumentation case retains its two-minute deadline. Results and APK hashes live under `test-results/native-device-credentials`.

The two flavor-local `DeviceCredentialSessionTest` selections separately cover concurrent callers, interrupted replies, durable request reuse, deletion during refresh, closed sessions and installation identity changes. These installed renewal cases do not render media or qualify hardware playback, physical devices, reference performance or signing.

The October 20 credential run uses a dedicated AOSP ATD API 35 phone and AOSP API 36 TV with the normally installed debug APKs. Each passes the three renewal cases plus invitation, disk-failure recovery and cancellation selections. Earlier Google API 36 phone attempts encountered launcher/System UI ANRs before consent; they remain failed attempts in the verification record. Run one installed-client selection at a time when host memory is constrained.

`node tests/windows/device-credentials.mjs` checks the unsigned packaged Windows client under a standard-user session. Build the executable first, configure the native HTTPS fixture variables below and explicitly trust the fixture CA in the test machine's certificate store. The script preserves certificate verification and uses the actual WebView2 and Credential Manager. It checks consent, expiry, rotation, process restart and replay revocation against the real services. It does not qualify installer execution or playback. Remove any temporary test CA trust afterward. Artifacts live under `test-results/windows-device-credentials`.

## Installed invitation pairing

Build the chosen flavor's debug application and instrumentation APKs with `FOXYTAIL_NATIVE_TEST_CA`, then set `NATIVE_TEST_SERIAL`, `NATIVE_INVITATION_FLAVOR=phone` or `tv`, and the native HTTPS settings below. Run `pnpm test:native:invitations` on a dedicated, booted AVD whose name contains `foxytail`. The runner clears that application's data.

The first case pastes a real single-use invitation into the installed client, verifies that no credential exists before consent, approves the displayed code in the original server session, then compares the Keystore credential's digest with the issued PostgreSQL session. The second restarts the app and verifies reconnection with the same credential and no second claim. The invitation enters instrumentation through an app-private file that is removed before use; it is absent from shell arguments and result files. Each case retains its two-minute instrumentation limit. Connection checks use an empty catalog and skip unrelated media generation. Results and APK hashes are saved under `test-results/native-invitations`.

These cases qualify the tested emulator workflows, not camera scanning, physical remote input, signing, startup performance or hardware playback.

## Installed release pagination

Build the selected flavor's application and instrumentation debug APKs with `FOXYTAIL_NATIVE_TEST_CA`, then set `NATIVE_TEST_SERIAL`, `NATIVE_RELEASE_FLAVOR=phone` or `tv` and the native HTTPS variables below. Run `pnpm test:native:releases` against a responsive, unlocked dedicated emulator; the runner clears that application's data. Use a current leaf certificate covering `127.0.0.1` and the emulator host address. The fixture rejects expired or not-yet-valid CA/leaf certificates before starting services.

The case searches through a controlled Newznab endpoint using the installed client's real HTTPS API and the configured PostgreSQL/Redis services. It requests seven provider pages, checks thirteen stored-page starts against their actual server order, verifies the final page and row, navigates backward, selects a release, returns to the current page and reopens saved review without another provider search. Rendered native row counts must remain between 1 and 50. TV uses remote activation and checks a Down/Center transition between pagination controls. Actual mounted text assertions read native views while the device drives touch/remote controls. The case retains a six-minute instrumentation limit and saves progress, APK hashes and screenshots under `test-results/native-release-pagination`. This does not qualify physical controls, commercial indexers, reference performance, signing or release APK execution.

## Installed manual episode and season requests

Build the selected flavor's application and instrumentation debug APKs with `FOXYTAIL_NATIVE_TEST_CA`, set `NATIVE_TEST_SERIAL`, `NATIVE_SCOPES_FLAVOR=phone` or `tv` and the native HTTPS variables below, then run `pnpm test:native:request-scopes`. Use a dedicated emulator: the check clears the selected application's data.

The case displays an API-created finite season request, rejects an out-of-range season and submits padded season/episode values. It then rejects overlapping episode ranges, requests season-zero episodes 1 and 3, opens their availability and verifies Down navigation between the TV rows before submitting an absolute anime episode. Persisted scopes and the canonical season list are checked through the real HTTPS API. The text helper uses native accessible text roles and condition-based touch or D-pad navigation within its ten-second deadline. The case retains the four-minute instrumentation limit and saves progress, UI diagnostics, APK hashes and observed synthetic request outcomes under `test-results/native-request-scopes`. It does not qualify physical-device input, startup performance or signing.

## Installed request policies

Build both application and instrumentation debug APKs for the selected flavor with `FOXYTAIL_NATIVE_TEST_CA`, then set `NATIVE_TEST_SERIAL`, `NATIVE_QUOTA_FLAVOR=phone` or `tv` and the native HTTPS variables below. Run `pnpm test:native:request-quotas`. Each case clears the selected application's data and uses a new administrator-approved device session.

The three cases separately save a finite limit and verify actual requests/excess rejection, search and page through another account's profiles while preserving its selected policy, and unlock to save another profile's protected policy without changing its ordinary settings. The directory and protected cases also enable auto-approval and verify its stored scope. Setup creates 65 profile choices through the isolated fixture database. Test assertions read persisted policies and usage through the installed app's credential and real HTTPS API. The fixture observes only synthetic ordinary request titles and verifies HTTP outcomes 200/200/429 alongside visible rejection and preserved input. Protected-case PIN input travels through an app-private file that instrumentation consumes and removes. The runner verifies the Android user and TV feature, installs normally, keeps the four-minute case limit and pulls progress/screenshots even after instrumentation failure. Modal checks wait for their visible heading, allowing long lists whose footer is outside the viewport. `NATIVE_QUOTA_METHODS` accepts a comma-separated subset of `RequestQuotasTest` methods. Results live under `test-results/native-request-quotas`. These are functional emulator checks; physical startup, remote keyboard entry, signing and performance require separate qualification.

Run `pnpm test:fixtures` with the configured PostgreSQL service to check cleanup after interrupted startup. Missing service logs, process metadata and tables are recorded as startup state. Other diagnostic errors remain failures, retain the data directory and still attempt schema cleanup. Native startup reports both its original error and any cleanup error.

## Installed playlists

Build both debug APKs for the selected flavor with the fixture CA, then set `NATIVE_TEST_SERIAL` and `NATIVE_PLAYLIST_FLAVOR=phone` or `tv` and run `pnpm test:native:smart-playlists`. Use the PostgreSQL/Redis and native HTTPS settings below. The certificate must cover `127.0.0.1` and the emulator host address. Each case clears the selected application's data.

The six cases separately exercise creation/persistence/live favorites, actual music playback with deletion consent, all six rule fields with credit roles, editor state after deleting a playlist with unsaved edits, next/previous playlist pages, and literal/empty playlist searches. Playback and editor-state cases create their setup playlists through the real API. Browsing cases share 101 named playlists and one literal-search fixture created through that API. Each case retains its four-minute limit. Title assertions wait for the selected view; text lookup reacquires stale nodes within its existing deadline. `NATIVE_PLAYLIST_METHODS` accepts a comma-separated subset of the methods in `SmartPlaylistsTest.kt`. Results, per-step progress and UI diagnostics are retained under `test-results/native-smart-playlists`, including partial results when instrumentation times out. The runner checks the active Android user, actual TV feature and completed music scan, wakes the dedicated device and installs the APKs normally before instrumentation. It does not force full ahead-of-time package compilation. Instrumentation failures remain failures even when ADB exits successfully. Text entry uses accessibility automation; these checks do not qualify physical keyboards, devices, startup performance, signing or complete remote-only input.

On the phone, the literal-search case verifies one-tap Connect and Search with the software keyboard visibly open. After Search, it dismisses and verifies the keyboard before scrolling to results, and requires the exact query to remain unchanged. The harness temporarily enables the IME alongside a hardware keyboard and restores the prior setting during cleanup. A missing keyboard fails the case. The TV case retains remote activation and keyboard dismissal.

## Installed Settings workflows

Build the selected flavor's debug application and instrumentation APK with `FOXYTAIL_NATIVE_TEST_CA` pointing to the fixture CA. Configure the PostgreSQL/Redis and native HTTPS variables described below, set `NATIVE_TEST_SERIAL` and `NATIVE_SETTINGS_FLAVOR=phone` or `tv`, then run `pnpm test:native:settings`. The certificate must cover `127.0.0.1` and the emulator's host address. Use a dedicated device: each case clears that application's data.

The four cases exercise enrollment confirmation/allowlists/history, viewing-only device approval and revocation, PIN changes followed by protected unlock/hide, and child-profile creation/switching while actual music is playing. The harness checks persisted policy/history and issued-session scope against the real server. Account-password/PIN test inputs enter the app through a private test file, which the instrumentation deletes before use; they are not passed in shell arguments or recorded in results. `NATIVE_SETTINGS_METHODS` accepts a comma-separated subset of the four method names in `SettingsTest.kt` for focused reruns. Results and UI diagnostics are retained under `test-results/native-settings`.

The runner quotes remote-shell arguments, binds instrumentation to the active Android user and preserves the instrumentation failure when diagnostic collection also fails. These functional emulator checks do not qualify physical devices, startup performance, signing or full remote traversal of every Settings control.

## Video protocol and local controls

Set `JAVA_HOME`, `ANDROID_HOME`, `NATIVE_TEST_TLS_CA`, `NATIVE_TEST_TLS_CERT`, and `NATIVE_TEST_TLS_KEY`, then run:

```sh
pnpm test:native:protocol
```

The certificate must cover `127.0.0.1`. The harness uses `https://127.0.0.1:18496`, the supplied PostgreSQL/Redis settings, an isolated schema, real generated media, and a compiled server/worker. It approves a test device with viewing access and passes its credentials only through environment variables. A temporary JVM trust store contains the test CA; it is removed during teardown. APK certificate policy is unchanged.

Both flavors run their local Android tests plus the live native video protocol test under Robolectric. The live test uses the production `PlaybackApi`, `VideoSessions`, track parsing, scoped media transport, and Media3 item construction. It selects Spanish audio and positioned captions, verifies delays and saved resume position, rejects old tickets after revocation, turns captions off, checks locked access and protected metadata masking, and rejects protected playback without a live native unlock. The local cases cover file-bound selections, malformed IDs/numbers/flags, command restrictions and notifications, and native unlock expiration.

This does not render video, run the installed track dialogs, or qualify hardware decoding, subtitle fidelity, lifecycle handoffs, HDR, audio routes, or TV focus. The installed APK and physical-device tests remain required.

Preparation retries transient HEAD timeouts within the same sixty-second deadline. Cancellation stops further attempts; rejected origins, redirects and authorization errors fail immediately. Local tests cover timeout/pending-response recovery, cancellation, deadline expiry and error redaction. These checks do not establish installed recovery on impaired physical networks.

Collections and watchlists use the shared session-bound model in both native variants. Headless tests cover delayed selections, revision conflicts, follow-up read failures and clearing obsolete writes. Both variants build with their saved-series/album navigation and failed-hide recovery views. Installed collection controls, remote focus and those recovery views still require device qualification.

The live music protocol test prepares an actual FLAC session through the production native boundary, retrieves its timed lyrics over HTTPS, checks file identity, fingerprints and cue timing, and rejects retrieval after cancellation. Local tests parse the bounded current-music snapshot used by the lyrics view. These tests do not qualify installed lyric rendering, scrolling or remote focus.

Sleep timer tests use the production native timer and an ExoPlayer under Robolectric. They verify elapsed deadlines through track changes, pausing once, delayed handler delivery, pending-navigation invalidation, replacement, cancellation and closing. A real MediaController connection verifies pause/play and queue mutation restrictions. Shared tests verify retired scopes and expiry during a held queue transition; the browser workflow exercises these cases with actual audio and a controlled clock. Music explicitly uses Media3's local CPU wake mode with the APK wake-lock permission, following its [wake-mode contract](https://developer.android.com/reference/androidx/media3/exoplayer/ExoPlayer.Builder#setWakeMode(int)). Physical power-management accuracy and process death still require device qualification.

## Installed background music

Build the phone and TV debug clients and instrumentation packages with the Android Gradle wrapper:

```sh
apps/android/android/gradlew -p apps/android/android testPhoneDebugUnitTest testTvDebugUnitTest lintPhoneRelease lintTvRelease assemblePhoneDebug assembleTvDebug assemblePhoneDebugAndroidTest assembleTvDebugAndroidTest
```

On Windows, use `apps/android/android/gradlew.bat`. Set `ANDROID_HOME` to the installed Android SDK.

Start an isolated Android emulator and set these environment variables:

| Variable | Value |
| --- | --- |
| `NATIVE_TEST_SERIAL` | The emulator serial, such as `emulator-5584` |
| `NATIVE_TEST_TLS_CA` | Path to the test CA certificate in PEM format |
| `NATIVE_TEST_TLS_CERT` | Path to the server certificate in PEM format |
| `NATIVE_TEST_TLS_KEY` | Path to its private key in PEM format |
| `NATIVE_TEST_ORIGIN` | HTTPS origin reachable from the emulator; defaults to `https://10.0.2.2:18496` |
| `NATIVE_TEST_BACKEND_PORT` | Free loopback port for the Rust server; defaults to `18097` |

The server certificate must cover `127.0.0.1` and the hostname in `NATIVE_TEST_ORIGIN`. Install its CA in the emulator's certificate store. Debug clients trust user certificates; release clients retain their system-CA policy. Keep the private key outside version control.

Supply the development PostgreSQL, Redis and FFmpeg settings through the ignored `.env` file, then run:

```sh
pnpm test:native:music
```

This clears Foxytail's phone and TV app data in the selected emulator. It builds the Rust server and production web assets, creates an isolated database schema, generates actual FLAC fixtures, starts the server and worker behind a loopback TLS proxy, and approves the test devices without administration access. Both APK flavors are installed and compiled before instrumentation starts.

Four playback/control tests run per flavor, each in its own instrumentation process. Album playback replaces an already playing engine through the interface, rejects renewal of its old session, advances in the background with a bounded player window, accepts Android pause/play/previous commands, and saves the final position with a newer server revision. Stop waits for final progress and session cleanup, and the host checks that no live music sessions remain. The one-minute sleep test repeats actual audio with the screen off, checks the app's CPU wake lock, waits for expiry and lock release, resumes playback, and cancels a replacement timer. Its cleanup stops the player and disables repetition even after failure.

The UI test returns from the native player with Android Back, scrolls to visible queue controls, selects and cancels a sleep timer, reads actual lyrics, follows a seek, refreshes and closes the lyric dialog, and stops music. The app and dialogs use native safe-area insets. Connection and control failures retain screenshots and window/session diagnostics in the test app's external files directory.

The renewal case repeats the current track, cancels its upcoming ticket through the actual server API, waits for the normal three-minute renewal cycle, and requires playback to continue. Explicit Next must obtain a fresh ticket. Its final stop must leave no live music sessions.

Five further cases per flavor generate and scan 260 actual music files, then independently traverse album, artist and track pages plus playlists and playlist contents. They count mounted native rows after paging and require fewer than 150 fixture rows to remain mounted. An empty queue must retain no fixture track rows. The complete command targets eighteen installed cases: eight playback/control cases and ten browsing cases. These checks do not substitute for physical performance measurements.

`NATIVE_MUSIC_FLAVORS=phone` or `tv` limits a diagnostic run; `NATIVE_MUSIC_BROWSING_ONLY=true` skips the playback/control cases. `NATIVE_MUSIC_BROWSING_CASE` selects one exact method from `MusicBrowsingTest` for diagnosis; omission runs all five. `NATIVE_MUSIC_PLAYBACK_CASE` selects `MusicBackgroundTest`, `MusicSleepBackgroundTest`, `MusicLyricsControlsTest`, `MusicRenewalTest` or `all` and omits browsing; it cannot be combined with a browsing selection. Successful runs retain scoped results and APK hashes in `test-results/native-music.json` and a schema-specific directory under `test-results/native-music`. Failed assertions pull the app's diagnostics before clearing its data in another run. List traversal inspects visible native views and uses touch gestures on phones or D-pad keys on TV. TV pagination checks the focused accessibility control before pressing Center and waits for actual list growth before continuing; it retains the exact endpoint and mounted-row assertions.

Instrumentation crashes and failed assertions fail the command even when ADB exits successfully. Teardown removes the fixture processes, schema and media; server and worker logs remain under `test-results`.

Both flavors running on a phone emulator do not establish Android TV remote navigation, physical audio routes, gapless timing, power consumption or signed release behavior. System UI, launcher and package-service failures prevent the installed test from qualifying playback; they must be resolved before recording a pass.

## Installed navigation

Build the phone/TV debug APKs and their instrumentation packages. Use a dedicated phone or Android TV emulator, the trusted TLS variables above, and the supplied PostgreSQL/Redis configuration:

For a device that cannot install a user CA, set `FOXYTAIL_NATIVE_TEST_CA` to the test CA certificate when building the debug APKs. Gradle verifies that it is a CA and generates a DER resource from its public certificate. The generated trust resources belong only to debug variants. Release packages must be inspected separately, even when that build setting is present. This build setting is separate from `NATIVE_TEST_TLS_CA`, which configures the host fixture's HTTPS client. Private key material is not copied into the APK. Keep the certificate and key outside source control.

TV classification uses the device's `android.software.leanback` feature, following [Android's hardware guidance](https://developer.android.com/training/tv/get-started/hardware). The image's `ro.build.characteristics` value is recorded for diagnostics and is not used to decide whether it is a TV.

```sh
NATIVE_NAVIGATION_DEVICE=phone NATIVE_TEST_SERIAL=emulator-5582 pnpm test:native:navigation
NATIVE_NAVIGATION_DEVICE=tv NATIVE_TEST_SERIAL=emulator-5584 pnpm test:native:navigation
```

This clears the selected variant's app data, approves an administrator device in an isolated server schema and checks all seven destinations and their rendered content. The phone layout must fit in two rows at the test device's font size. The TV run requires an actual TV system image and also sends D-pad input through every tab in both directions, checks row boundaries, reaches the server action and Search, and verifies focus restoration. It also verifies navigation with the keyboard closed, keeps text focus while the real TV keyboard is open, and returns to navigation after Back closes it. A focused Search screenshot records the visible input outline. Pairing setup in these checks uses instrumentation input; it does not qualify touch-free URL entry. APK hashes, device identity, screenshots, native layouts and results remain under `test-results/native-navigation`. Inspect screenshots at their original resolution; compare the native layout bounds when a resized preview suggests clipping.

The TV system image and physical remote/device results must be recorded separately from TV APK tests on a phone emulator. These navigation checks do not qualify player controls, input repeat, lifecycle, HDR or physical performance.

## Installed artwork controls

Build both debug clients and their instrumentation packages. With a dedicated emulator and the music harness's trusted TLS and database variables, run:

```sh
pnpm test:native:artwork
```

This clears both clients' app data, installs and compiles the APKs, and pairs administrator-approved test devices in an isolated server schema. It generates an actual local album cover and runs three independent instrumentation processes per flavor. The host stops the client between cases and checks persisted preferences and image fingerprints through the server API.

The cases hide artwork, reopen the application with None selected, restore Local, reopen again with Local selected, reject an invalid provider identifier with an inline recovery message, and close artwork and provider credits with Android Back. Credits must include the TMDB logo and attribution. No live TMDB or MusicBrainz API request is made. Results, exact APK hashes, screenshots and failure diagnostics are retained under `test-results/native-artwork/<schema>`.

Both variants on a phone emulator qualify only these interactions. Protected image-cache cleanup, physical device behavior, TV remote focus and release signing need separate qualification. See [implementation status](IMPLEMENTATION_STATUS.md) for completed runs.

Set `NATIVE_ARTWORK_FLAVORS=phone` or `tv` for one variant. `NATIVE_ARTWORK_EDITOR_ONLY=true` runs only the provider-error, dialog-header and credits case; it does not qualify restart persistence. Screenshots wait for the native layout to settle after the error appears.

For protected artwork, run `pnpm test:native:artwork:privacy` with the same dedicated emulator and TLS variables. This clears app data before each case and pairs viewing devices, generates a real local protected poster and waits for its actual decoded entry in the production Fresco image pipeline. It then hides the library, revokes the exact device through the server API, signs out or switches servers. Assertions check the secure window flag, removed view, decoded and encoded memory caches, absence of a disk entry and rejection of the previous image URL. Self sign-out must delete its credential. Switching must retain it and deny the old image; the host then injects a residual server unlock for that exact device, and reconnecting must lock it before accepting the saved session without another pairing. It targets eight cases across both variants and writes scoped results to `test-results/native-artwork-privacy`. These tests do not qualify image cleanup after process death, OS task previews, physical displays or every in-flight decode race.

## Installed session revocation

Build both debug clients and instrumentation packages. With the same emulator and TLS variables as the music harness, run:

```sh
pnpm test:native:sessions
```

This clears both clients' app data and pairs devices with viewing access. Each test writes a local readiness marker; the host then changes that exact new device's session through the server API. One case starts actual native music and checks that revocation clears the player and saved credential and rejects the old token. Another unlocks an actual protected library and checks that an idle view disappears and the native scope locks. A third resets the protected PIN on the server, requiring the idle client to purge its protected view even though its token remains valid. A fourth removes the profile's library grant through the API and checks the same cleanup without revoking its token. The command targets eight cases across both variants. No downloader service is required.

`NATIVE_SESSION_FLAVORS=phone` or `tv` limits a diagnostic run. Successful runs write `test-results/native-sessions.json` with APK hashes and server-revocation checks. Logs and failed UI diagnostics remain under `test-results/native-sessions`. Qualification status is recorded in [implementation status](IMPLEMENTATION_STATUS.md); compilation alone does not qualify these cases or physical privacy surfaces.

## Installed saved servers

Build both debug clients and instrumentation packages. With the emulator and TLS variables above, run:

```sh
pnpm test:native:servers
```

The harness starts two actual isolated server installations and a second HTTPS address for the first installation. Four cases per flavor check separate address credentials, certificate and identity mismatch rejection, an offline chooser and reconnection without another pairing, forgetting one server while retaining another, and explicit reset after corrupted public address storage. The certificate must not cover `localhost`: a temporary device tunnel uses that hostname to verify rejection without saving an address or replacing a credential. The offline case returns actual 503 responses at the first server's test proxy; the second server remains reachable. Database assertions check that reconnections create no extra device sessions.

The offline case also cancels an edit, rejects an empty name, saves a trimmed local name and checks the same name and credential after reconnection. It reveals the saved row and input before reading the value, since reconnecting moves the address to the end of the list. The [October 17 record](verification/server-names-20261017.json) includes all four checks on phone and actual TV images with matching source snapshots.

`NATIVE_SERVER_FLAVORS=phone` or `tv` limits a diagnostic run. Success writes APK hashes and results to `test-results/native-servers.json`; failed cases retain UI diagnostics. This clears the selected clients' app data. It does not qualify physical LAN/VPN routing, hostile certificates, QR scanning, NSD or TV remote input.

## Installed pairing storage recovery

Build the selected debug application and instrumentation APK. Use the same PostgreSQL/Redis and trusted HTTPS fixture variables as above, set `NATIVE_TEST_SERIAL` to a dedicated emulator and `NATIVE_PAIRING_FLAVOR` to its actual `phone` or `tv` image, then run:

```sh
pnpm test:native:pairing
```

The harness clears that client's data and starts a real isolated server with automatic approval disabled. After the client displays its challenge, the host temporarily removes write permission from the owned application's preferences directory, then explicitly approves viewing access. The installed client must show its real credential-write error without saving a credential. The host restores the directory's original mode before Retry connection. A separate instrumentation process then reconnects using the durable credential. Database assertions require exactly one consumed challenge and one non-administrator session, the same credential digest and locked protected access throughout. Cleanup restores the original mode even after failure.

Results and diagnostics are written under `test-results/native-pairing-recovery`. The [October 17 record](verification/device-pairing-recovery-20261017.json) covers both emulator flavors with matching source snapshots. This does not qualify physical Keystore hardware, signed releases, server-side cancellation or every storage failure.

Set `NATIVE_PAIRING_CANCEL=true` to run the cancellation cases instead. The first cancels a pending challenge; the second causes the same real disk-write failure and cancels the already issued approval after restoring the directory's original mode. Installed assertions require an editable connection screen and no local credential. Database assertions require a cancelled challenge, no session for the pending case, and a revoked, locked session for the issued case. Results use `test-results/native-pairing-cancellation`. These cases require migration 44 and do not change the qualification scope of the earlier storage-recovery record.

The current [cancellation record](verification/pairing-cancellation-20261017.json) covers all four cases on both flavors using matching source snapshots. Failed credential writes must not remain readable from the Android preferences cache. An initial TV APK installation timed out before any application assertions; the passing run retained its installation deadline after bounded package-manager readiness checks. Release APKs were inspected but not installed or signed.

## Installed music metadata

Build the debug application and instrumentation package with the test CA described above. Set `NATIVE_TEST_SERIAL` to a dedicated emulator and `NATIVE_MUSIC_METADATA_FLAVOR` to `phone` or `tv`, then run:

```sh
pnpm test:native:music-metadata
```

The harness clears the selected application's data and grants its isolated test device administration access. It verifies artist conflicts with a preserved draft, album validation, saved values, a disabled undo action while a draft is pending, Android Back, current-source restoration through history and unchanged original FLAC bytes. Results, screenshots and window hierarchies are written under `test-results/native-music-metadata`. Run both flavors for emulator coverage; physical devices and signed releases require separate qualification.

## Installed acquisition and imports

Build both debug clients and instrumentation packages using the Gradle command above. Use a dedicated emulator with the same trusted test CA and TLS environment, then run:

```sh
pnpm test:native:acquisition
```

This clears both clients' app data. In addition to the database, Redis and TLS settings, set `NATIVE_TEST_SCHEMA` to a fresh `e2e_` plus sixteen lowercase hexadecimal characters, and the variables `scripts/start-download-test-service.sh` sets for `tests/fixtures/nntp.py`: `NNTP_TEST_HOST`, `NNTP_TEST_PORT`, `NNTP_TEST_PASSWORD` and `NNTP_TEST_SHA256`, the SHA-256 of its generated FLAC. The built-in downloader retrieves the album from that server.

For the pause, resume and cancel checks the downloader points at an unused local port, so uploaded documents stay queued. The test uses a controlled Newznab HTTP server and configuration-bound MusicBrainz cache entries, so it does not qualify commercial indexers or live MusicBrainz responses. Devices receive explicit administration consent in this harness; the music and protocol harnesses retain viewing access.

The workflow searches for an album, reloads saved release preferences, selects a release, retrieves it over NNTP, confirms the exact import manifest, checks the imported bytes and starts native playback. It opens and leaves the schedule editor with Android Back, saves a five-minute interval, reopens it to verify the saved value, and disables the schedule before manual retrieval. Document tests cancel the system picker, select an actual NZB, and exercise downloader controls. A protected workflow opens the picker from an unlocked session, verifies relocking, unlocks again, explicitly chooses the private request, submits the document, and hides the resulting download. Descriptor tests read an actual pipe and cancel a blocked read.

`NATIVE_ACQUISITION_FLAVORS=phone` or `tv` limits a diagnostic run. `NATIVE_ACQUISITION_UPLOAD_ONLY=true` skips release/import playback and marks its result as upload-only. Qualification requires the complete workflow on both variants. Failed UI assertions retain logs, screenshots and window hierarchies under `test-results/native-acquisition`. Successful runs write `test-results/native-acquisition.json`. Teardown stops the compiled server/worker and removes their isolated schema and media. These emulator checks do not qualify other document providers, physical playback, TV remotes, signing or performance targets.

Native UI failure artifacts also include a bounded `*-layout.json` containing mounted-view classes, visibility and bounds. Password text is masked. These records help distinguish missing views from scrolling or accessibility failures; they are test artifacts, not production telemetry.

## Installed video import review

Build both debug clients and instrumentation packages, then use the emulator and TLS variables above:

```sh
pnpm test:native:imports
```

The harness clears application data and pairs independently with administration consent before each case. Six installed cases cover movie, season and absolute-anime imports across phone and TV APKs. They edit combined-episode mappings, browse requested coverage, leave with Android Back, select a managed library, and require renewed confirmation after file selection changes. The host verifies the accepted manifest and mappings, preserved original and imported SHA-256 hashes, caption bytes and filesystem containment. Saved-server reconnection is qualified separately by the server-connection harness.

This imports a completed download folder with actual video and caption files. It does not qualify NNTP retrieval, commercial providers, native video rendering, physical devices or TV remote input. `NATIVE_IMPORT_FLAVORS=phone` or `tv` limits a diagnostic run. Successful runs write `test-results/native-import-review.json`; logs and failure diagnostics remain under `test-results/native-import-review`. Check [implementation status](IMPLEMENTATION_STATUS.md) for actual qualification results.

## Installed connection QR codes

Build the phone or TV debug application and its instrumentation APK, plus the compiled server and web bundle. Use the PostgreSQL/Redis and native HTTPS fixture variables described above. Set `NATIVE_TEST_SERIAL` to a dedicated emulator and `NATIVE_NAVIGATION_DEVICE` to its actual `phone` or `tv` image, then run `node tests/native/connection-qr.mjs`. This clears that application's data.

The phone check requires a back camera presenting a QR for `NATIVE_TEST_ORIGIN` (default `https://10.0.2.2:18496`). Run `pnpm test:native:qr:camera` to generate `test-results/native-qr-camera.png` and its checksum metadata using the configured FFmpeg. Android Emulator accepts that file with `-camera-back imagefile:<absolute-path>`; it does not require a host webcam. Keep the emulated front camera enabled when the image advertises a front camera, so CameraX's device validation remains consistent. The checks deny the actual camera permission and close the scanner, then separately allow it, decode frames through CameraX/ZXing, assert that scanning creates no pairing/session/credential, and explicitly connect. The host reviews and approves that exact challenge through the real API.

The generated 640×480 frame puts its 240-pixel code near the upper-left corner because the current emulator's image-file preview crops a centered code. Permission actions wait for the actual system dialog to stabilize and check the resulting permission state. Applications are compiled once before the cases, and each case clears its own app data. A cold-boot app startup ANR and an Android System UI ANR were observed during development; these functional checks do not qualify startup performance.

The TV check decodes the QR from an actual screen capture, checks its public code against the pending database challenge, asserts that no device session or credential exists before approval, and verifies pairing afterward. It requires a real Leanback system image and checks that camera permission and the scan action are absent. Results, hashes and diagnostics are written under `test-results/native-connection-qr`. These checks do not qualify physical cameras, phones, TVs or invitation QR codes.

## Packaged Windows startup and credentials

Build the release executable and installers with `pnpm --filter @foxytail/windows build`, then run `node tests/windows/packaged.mjs` from a normal Windows user session. The harness rejects an elevated session before launching the app. It uses a separate WebView2 profile and loopback debugger, preserves the application certificate policy, and cleans up only its own process tree and randomly identified test credential.

The intended checks cover packaged assets, invalid-address recovery, actual Credential Manager storage/removal and origin binding, and external top-level navigation denial. A successful run writes exact executable hashes and scoped results under `test-results/windows-packaged`. This harness does not install an MSI/NSIS package or qualify authenticated server workflows, native playback, signing or hardware. The current host has not passed these GUI checks: its elevated session prevents the debugger environment override, as described by the [WebView2 maintainers](https://github.com/MicrosoftEdge/WebView2Feedback/issues/5645). Do not change machine-wide browser policy to run the test.

Actual Credential Manager tests run independently through `cargo test --manifest-path apps/windows/src-tauri/Cargo.toml --locked credentials::tests`. They write only randomly identified test entries, verify separate server identities and addresses, invalid and corrupted values, and clean up those entries. Check implementation status for recorded results.

`cargo test --manifest-path apps/windows/src-tauri/Cargo.toml --locked activation::tests` checks the native activation boundary, including HTTPS origins, ports/IPv6, exact routes, public codes, credentials, fragments, extra parameters and non-web schemes. Browser connection tests exercise its invocation, error/retry and unchanged webview location through a simulated bridge. These do not establish actual OS browser dispatch or an authenticated packaged-Windows approval flow.

## Windows accessibility workflows

`node tests/windows/accessibility.mjs` drives the packaged release executable through Windows UI Automation. Build the Windows release and compiled server first, and supply the PostgreSQL/Redis and `NATIVE_TEST_TLS_CA`, `NATIVE_TEST_TLS_CERT`, `NATIVE_TEST_TLS_KEY` variables. The fixture uses separate loopback ports 18516/18117 and an isolated schema. It does not start a development server or enable a browser debugger.

The positive workflow requires the fixture CA to be already trusted in this Windows user's Root store. It targets real pairing and catalog retrieval, actual Credential Manager storage, saved reconnection without another device session, relocking an injected residual grant, sign-out and fresh pairing. That positive workflow remains unqualified on the current host. The harness opens the certificate store read-only and does not install a CA or alter browser policy.

Set `WINDOWS_TEST_CERTIFICATE_REJECTION=true` with a CA absent from that store to verify rejection instead. This separately checks packaged startup, accessible address entry, invalid-URL recovery, failed HTTPS discovery, absence of a pairing/session/credential and an editable connection form afterward. Four checks pass on the current release executable. The host verifies actual PostgreSQL state; its own HTTPS client trusts the fixture CA while the packaged client must reject it.

Results include executable hashes, the final accessibility tree, server assertions and unchanged trust state under `test-results/windows-accessibility`. The app uses a separate WebView2 profile, and cleanup touches only its own process tree and fresh installation's credential. These checks do not install an MSI/NSIS package or qualify playback, signing or hardware.
