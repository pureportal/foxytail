# Running Foxytail

Foxytail is under implementation. Read [implementation status](IMPLEMENTATION_STATUS.md) before deploying it. The original design and its release gates remain in the [product specification](PRODUCT_SPECIFICATION.md) and the other documents in this directory.

## Local builds

Install Rust 1.101.0, Node 24.24.0, pnpm 12.31.0, PostgreSQL, Redis, and an independently licensed FFmpeg 9.0.2/ffprobe build. Windows requires the Visual Studio C++ build tools. Android uses Java 21, Android SDK 37, NDK 28.2.13676358, and Gradle 9.4.1 through the committed wrapper.

Library inputs must be individual media files. Playlist and manifest formats, including concat, HLS and DASH, are rejected even when renamed with a media extension. Local SRT and WebVTT captions remain supported. Replacing an indexed file with an unsupported input makes its playback unavailable; scanning a restored file preserves its catalog identity, favorites and history.

Copy `.env.example` to `.env` and supply your own database and Redis credentials. `MEDIA_MASTER_KEY` is 32 random bytes encoded as 64 hexadecimal characters. Keep this key with your encrypted backups: integration credentials cannot be recovered without it. Every password/key setting accepts a corresponding `_FILE` variable. Environment variables take precedence over `.env`.

Secret files accept an optional UTF-8 BOM. Surrounding whitespace is ignored.

The server's billing crate comes from the private `pureportal/pureportal-kit` repository, and `@pureportal/*` npm packages come from GitHub Packages. Builds need GitHub access to both: a Git credential for the kit, and a token with `read:packages` in your user-level pnpm configuration (`pnpm config set "//npm.pkg.github.com/:_authToken" <token>`). Docker builds take them as the `PUREPORTAL_KIT_TOKEN` and `NODE_AUTH_TOKEN` build secrets.

```sh
pnpm install --frozen-lockfile
cargo build --locked
pnpm build
pnpm api:generate
```

For a fresh database, an administrator can run `node scripts/provision-database.mjs`. It creates the configured database only when absent. Normal server startup applies serialized SQLx migrations automatically. Set `MEDIA_AUTO_MIGRATE=false` when using a separate migrator and an unprivileged runtime role.

After an upgrade, `pnpm db:check` verifies that every source migration was applied successfully and that its database checksum still matches the SQL file.

Start the server and worker:

```sh
cargo run -p media-server -- serve
cargo run -p media-server -- worker
```

On its first start the server logs a `setup_link`. Open it within 24 hours to create the administrator account, then choose who may create accounts, the sign-in methods and the SMTP server for email codes. Change these later under **Settings → Sign-in**. There are no default credentials.

Passwords require six characters by default. Set `MEDIA_PASSWORD_MIN_LENGTH` to a value from 1 to 1024 in the server environment or `.env`, then restart the server to change the minimum for new accounts. Browser setup, command-line bootstrap, and account creation in Settings use this setting. Existing passwords remain valid.

For unattended setup, set `MEDIA_BOOTSTRAP_PASSWORD` and run `cargo run -p media-server -- admin bootstrap --username admin`, then remove that variable. Browser and command-line setup both refuse to create another account after setup.

To recover an existing account, set `MEDIA_RECOVERY_PASSWORD_FILE` to a protected UTF-8 file containing its new password, or set `MEDIA_RECOVERY_PASSWORD` for the command, then run:

```sh
cargo run -p media-server -- admin reset-password --username your-account
```

Run this on the server with its database and encryption configuration. The command applies the configured password minimum and revokes every browser and device session for that account, cancels its playback and unredeemed device approvals, and requires clients to sign in or pair again. Account permissions, profiles, media and PIN remain intact. Remove the recovery variable and secret file afterward. This command is available only through the server CLI.

In Machdoch, select **Foxytail development** to start the server, worker, web client, and Windows desktop client. The local `.env` must contain the service credentials above, `MEDIA_PUBLIC_BASE_URL=http://127.0.0.1:43990`, and `MEDIA_ALLOW_LOCAL_HTTP=true`.

The individual commands are `pnpm dev:server`, `pnpm dev:worker`, `pnpm dev:web`, and `pnpm dev:desktop`. Fixed loopback ports are 43990 for the server, 43991 for web, 43992 for the desktop frontend, 43993 for web preview, 43994 for end-to-end tests, and 43995 for the Compose web proxy. Frontend development commands stop if their port is occupied.

The server and worker development commands rebuild and restart on changes to Rust sources, migrations, Cargo configuration, or `.env`. Build or executable-staging failures leave the current process running until the next successful change. Temporary executable locks retry automatically; a newer change replaces the waiting build. Web and desktop clients reload through Vite and Tauri.

The Windows development client permits loopback HTTP when using these development commands. Packaged release clients require HTTPS. The SDK's device credential controller requires an explicit loopback opt-in for development; remote HTTP addresses remain unavailable.

The server exports OpenAPI 3.1 with `media-server openapi`, without connecting to services. `/api/v1/openapi.json` serves the same contract. `pnpm api:generate` updates the committed schema and shared client types; `pnpm api:check` rejects drift. Application type checks use TS7. The isolated generator pins TypeScript 5.9.3 for the JavaScript compiler API, which [TS7 does not expose](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API).

## Metadata operations

Provider previews and item refreshes require a running worker. `POST /api/v1/integrations/{id}/metadata` accepts a provider reference; `POST /api/v1/items/{id}/metadata/refresh` accepts an integration ID and reference. Both return `202` with an operation ID. Read its state at `GET /api/v1/provider-operations/{id}`, or cancel queued/running work with `DELETE` at that URL, using the same authenticated session.

Refreshing metadata continues after closing the editor. Use Cancel refresh to stop it. Migration 30 cancels unfinished provider operations; reissue them after upgrading the API and workers together.

A paired device is either bound to one account or shared. A device approved by a non-administrator is always bound to that account and opens it directly on every start. An administrator chooses the mode while approving: **Only me** binds the device to the administrator, and **Shared** lists the accounts allowed on it. A shared device asks who is watching on every start, accepts several viewers at once, returns to that question after 10 minutes without input (not during playback), and never offers Settings, sign-out or administration. Administration requires an administrator to select it explicitly for a bound device.

Administrators can manage **Settings → Device pairing** on web/Windows and Android/TV. New installations allow enrollment and approval by all accounts. Choose **Selected accounts** to restrict who may approve devices, or turn off **Allow new devices** to stop enrollment. Disabling enrollment cancels pending codes while preserving already paired devices. Removing a selected approver cancels its unredeemed approvals. **Pairing history** records requests, decisions, redemption, cancellation and expiry without device codes or credentials. Migration 45 applies these controls automatically; upgrade the API and worker together.

On Android, choose **Scan server QR** and allow the back camera. Scan an HTTPS server address or device invitation, then choose **Connect** to verify the installation and request access. Denying camera access or closing the scanner leaves manual address entry available.

For an invitation, an administrator opens **Settings → Devices → Add device** in the approving browser or Windows session. Scan the displayed QR on Android, or use **Copy invitation** and paste the link into the Windows or Android server field. Invitations expire after five minutes and can be claimed once. Compare the device name and code in the original approving session, then choose **Approve device** or **Deny device**. Viewing access uses that session's profile; administration requires explicit consent, and protected libraries stay locked. **Cancel invitation** invalidates the invitation and revokes any session it issued.

An invitation link stores its reference in the URL fragment rather than a request query. Opening it in a browser displays its QR and removes the fragment from the current history entry; it does not sign in or claim the invitation. Keep that link private until pairing finishes. Profile changes, password recovery, revoked or deleted approving sessions and permission changes prevent outstanding invitations from authorizing access. Disabling enrollment or removing the approving account also invalidates outstanding invitations. Migration 58 applies automatically. Upgrade the API and workers together.

Android TV displays a short device code and an activation QR. Open that QR with another device, or visit the displayed `/activate` address and enter the code. Sign in to that server, choose a profile, review the device name, then approve or deny it. The QR carries the public code rather than a device credential. Codes expire after five minutes; reconnect after expiry or denial. Activation links use `MEDIA_PUBLIC_BASE_URL`, which must be reachable from the approving device.

`MEDIA_PUBLIC_BASE_URL` must be the externally reachable HTTPS origin. Forward the built web application, `/api/`, `/.well-known/`, and media routes through the same HTTPS proxy. The development exception, `MEDIA_ALLOW_LOCAL_HTTP=true`, permits only a loopback HTTP public origin. Packaged clients require HTTPS and do not disable certificate verification.

Choose libraries inside `MEDIA_DATA_ROOT`. Every library accepts imports and downloads; this does not enable automatic deletion or replacement. Every account sees every library, and every library is scanned automatically (daily by default; change the interval under **Scan schedule**). Adult and hentai folders belong to the same library but stay hidden until an adult account unlocks them with its PIN.

Child accounts have a birth year. They see titles rated up to their age; **Allowed ratings** in **Settings → Users** raises or lowers that limit by one rating step at a time (0, 6, 12, 16, 18). Ratings come from TMDB (German ratings first, then US); titles without a known rating stay hidden for children. When an adult picks children for a **Watch party**, or several viewers share a device, the youngest child's limit applies and protected content stays locked. A lock, profile switch, or revoked device invalidates subsequent media requests; already delivered bytes cannot be withdrawn.

Manual sign-out, server changes and profile changes clear the current search and library selection. Opening the server chooser hides protected libraries first. Saved device connections retain their credential when switching servers, but reconnect with protected libraries locked; unlock them again with the PIN.

Windows stores device credentials in Credential Manager separately for each server identity and HTTPS origin. Saving or forgetting one address does not replace another address's credential. Addresses must remain HTTPS origins without a path, user information, query or fragment.

Paired devices use a 15-minute access credential and a rotating refresh credential. Refresh extends inactivity expiry by 30 days, up to a 90-day session limit; pairing is required again at that limit. Renewal preserves the selected profile, viewing/administration permissions and existing protected-unlock deadline. Windows uses Credential Manager and Android uses its Keystore-backed encrypted store for both credentials. Saved address lists contain neither credential.

If renewal loses its reply or cannot save the replacement, restore connectivity or access to protected storage and retry the failed action. The client retains the same prepared renewal request for recovery for five minutes. Reusing an old refresh credential with another request revokes that device session and its playback. Changing the server installation, password recovery or device revocation requires fresh consent.

Migration 59 retires all existing single-token device sessions and their playback. Upgrade the API, workers and clients together, then forget the saved Windows and Android/TV connections and pair them again. Browser sessions, accounts and libraries remain intact. The current clients accept only the new credential format.

The Windows pairing link opens the activation page through the system browser. After the new client connects, choose **Settings → Refresh devices** to update its entry before revoking access. Device approvals keep profile selection fixed until the decision completes.

If approval succeeds but saving the device credential fails, restore access to the client's credential storage and choose **Retry connection**. The client retries the received approval without redeeming its single-use code again. Connection controls wait while the credential is being written.

Choose **Cancel pairing** to invalidate a pending challenge or revoke an approval that has not been saved. If the server is unreachable, **Retry cancellation** keeps the attempt retired locally until the server acknowledges it. Changing or forgetting a pending connection also waits for cancellation. Android's address field becomes editable after cancellation.

Migration 44 retires existing pairing challenges and links newly redeemed challenges to their issued sessions. Installation identity and existing paired sessions are preserved. Upgrade API and workers together; obtain a new code for a challenge started before the upgrade. The private device code is accepted only in the body of `POST /api/v1/auth/device/cancel`; it is never part of the public activation link.

In the server chooser, select **Rename**, edit **Server name**, then choose **Save name**. Saved names belong to this client and address, work offline, and survive reconnection.

Unreadable saved addresses show a reset action in the web/Windows server chooser. Reset removes only the saved address list. A failed reset leaves the list intact. Forgetting waits for credential removal before another chooser action can start; a full list requires forgetting an address before adding another server.

Manual imports use files staged in `MEDIA_DATA_ROOT/incoming`, outside library roots and the download folder. Select a library when submitting an NZB. Completed downloads are verified, copied without replacing existing files, and scanned before the request becomes available. A failed import retains its manifest and journal; retry it after fixing the storage or file problem. Protected requests require a matching protected library.

## Libraries

**Settings → Libraries → Add library** asks for a name and one folder per disk. Foxytail creates the same layout in every folder:

```text
Movies/TV  Movies/Anime  Movies/Adult  Movies/Hentai
Series/TV  Series/Anime  Series/Adult  Series/Hentai
Books      Music
```

Every title gets its own folder, and files carry their resolution: `4K`, `1440p`, `1080p`, `720p`, `576p` or `480p`, or the exact size such as `640x352` when it fits none of these. A 4K and a 1080p copy of the same film live side by side in one folder, so there is no need for separate libraries per resolution. Adult and Hentai are kept in a private part of the library that only appears to adult profiles while unlocked. Folders must be inside `MEDIA_LIBRARY_ROOTS` and separate from existing libraries and download folders. **Add disk** adds another drive; new titles go to the disk with the most room unless the title is already on one.

Foxytail decides where each title belongs from its metadata: films whose TMDB entry is Japanese animation go to **Movies/Anime**, anime series to **Series/Anime**, protected requests to **Adult** or **Hentai**, books and comics to **Books**, albums to **Music**.

Older libraries made of separate folders keep working. To move them into the new layout, create a library on the same disks and choose **Move libraries here** on its card. **Preview** lists every title and where it goes. Copies of the same title from different libraries (for example FullHD and 4K) end up in one folder. Titles stay put when the new library has no folder on their disk, or, in Docker, when the old and new folders are separate mounts. Moving only renames folders on the same disk, so it is quick; mount the parent folder once rather than each library folder separately. Watch progress, favorites, playlists, watchlists, collections and request links carry over. Emptied libraries are removed, and custom artwork must be chosen again.

## Uploads

Administrators can add their own files in the browser or the Windows app. Starting an upload needs the same PIN or password confirmation as Settings; Foxytail asks for it when files are dropped or chosen and settings are locked. Uploads already running finish after settings lock again.

- **Upload** in the top bar: pick Movies, Series, Anime, or (when unlocked) Adult or Hentai, search for the title, then drop or choose files.
- On a movie or series page: drop files anywhere on the page to add them to that title. A movie upload becomes another version. Series files need `S01E02` in the name; otherwise Foxytail asks for the episode.

Uploads are sent in 8 MB parts and resume where they stopped after a dropped connection; after a reload, choose the same file again in **Uploads** to continue. Files are staged in `MEDIA_DATA_ROOT/incoming/uploads`, then verified, named like downloads and scanned. A reverse proxy in front of Foxytail must accept 16 MB request bodies for `/api/v1/uploads/` (`client_max_body_size 16m;` in nginx, as in `deploy/nginx.conf`).

## Requesting and downloading

1. In **Settings → Downloader**, enter your Usenet news server (address, port, username, password, connections). Foxytail downloads with its own built-in downloader in the worker; there is no separate download service to install. Downloads are stored in `MEDIA_DATA_ROOT/downloads`. A download waits instead of failing when the connection drops or the disk lacks room for the download and its unpacked files, and resumes from the articles it already received. Cancelling a download deletes its files; finished downloads leave the history after 14 days.
1. Optionally choose a VPN for downloads in the same page:
   - **None**: downloads connect directly over TLS.
   - **NordVPN**: paste an access token from the NordVPN account page (Services → NordVPN → Access token). Foxytail fetches the account's WireGuard key and a recommended server itself; optionally choose a country.
   - **WireGuard**: paste or load the `.conf` file from any WireGuard VPN provider (for example Mullvad, Proton VPN, Surfshark, IVPN).

   The VPN runs inside the worker process, needs no Docker changes, root rights or system network configuration, and only carries download traffic. Host names of the news server are resolved through the VPN. While a VPN is chosen but not connected, downloads wait instead of using the direct connection. After connecting, Foxytail compares the public address seen through the VPN with the server's own address, refuses to download if they match, and shows the VPN address on the Downloads page. A VPN that stops answering for two minutes is rebuilt (NordVPN picks a fresh server); failed connections are retried after 30 seconds, then with growing pauses up to 15 minutes, or immediately with **Reconnect**. OpenVPN is not supported because it needs system network privileges; use the WireGuard configuration of the same provider instead.
1. In **Settings → Indexers**, add an indexer (**Indexer (Newznab)**, its address and API key).
2. In **Settings → Libraries**, add a library. Downloads go to the library disk with the most free space.
3. In **Discover**, pick a title and select **Request**. Foxytail chooses the library folder itself.

**Discover → Books** lists trending books, children's books and comics from Open Library and manga from AniList. **Discover → Music** shows ListenBrainz's weekly and yearly album charts and new releases, searches MusicBrainz and loads covers from the Cover Art Archive. Add **Open Library**, **AniList** or **MusicBrainz** (with a contact address) in **Settings → Metadata** to enable them.

Foxytail searches your indexers, scores every release, downloads the best one and moves the finished files into the library. Each file is renamed and verified, and the download folder is then removed. Movies become `Title (Year) [tmdbid=N] [imdbid=ttN]/Title (Year) [tmdbid=N] [imdbid=ttN] - Bluray-1080p - Extended HDR - x265 EAC3-Group.mkv`. Series stay in one folder per show: `Title (Year) - S01E01 - Episode [DSNP][WEBDL-1080p][EAC3 5.1][DV HDR10][h265]-Group.mkv`. A library folder that already has the same `tmdbid` is reused.

Quality has three choices. **Balanced** favours efficient encodes, **Best quality** favours remuxes and lossless audio, and **Smaller files** favours the smallest healthy encode. A library whose name contains `4K`, `UHD` or `2160` targets 2160p; others target 1080p. **Audio** picks a required language and strongly prefers releases that also carry the original track, including `German.DL`, `DUAL` and `ML` releases without language data from the indexer. **Original language** penalises dub-only releases. Releases under a translated or alternative TMDB title count as the requested title when their year matches. Cinema copies, disc images, 3D, burned-in subtitles, passworded posts, wrong titles or years, and files too small for their resolution are rejected. **Requests** shows the progress of each title. **Find releases** shows every candidate with its score and lets you choose one yourself.

## Provider requests

Integration tests and indexer capability checks also run in the worker. `POST /api/v1/integrations/{id}/test` and `POST /api/v1/integrations/{id}/capabilities` return `202` with an operation ID. Inspect or cancel unfinished work at `/api/v1/provider-operations/{id}` using the initiating session. The same operation endpoint serves metadata searches, request resolution, previews and refreshes. **Settings → Integrations** shows each test's result and provides **Cancel test** while work is pending.

Migration 32 removes saved metadata, search and episode responses so the worker can fetch them with the current settings. Catalog metadata, progress and completed operations are retained. Restart the API and workers together after upgrading; clients must use the current operation endpoints. Capability requests use `POST`.

Add TMDB, MusicBrainz, or AniList in **Settings → Integrations**, then use **Requests → Find a title**. Choose the media type, provider, language, and title. TV requests can cover a full series, a season, or an episode; AniList requests can cover its title or an absolute episode. Album searches distinguish a release group from a specific edition. The server resolves each selected reference before creating the request. Approval and deduplication use that canonical identity and scope; a movie and TV series with the same numeric ID are separate requests. Manual title requests remain available without a provider.

Ordinary provider requests reconcile with independently scanned catalog media before acquisition. Exact movie identities, captured television/anime episode coordinates, and a specific MusicBrainz release with a complete captured track list can satisfy a request. Approval and quota policy still apply. Scans and metadata edits recheck availability; missing files or changed identities require attention, and restoring matching media recovers the request. Episode coverage retains all available versions and respects the viewing profile's library grants. Protected requests match only protected libraries, and ordinary requests match only ordinary libraries. Requests without resolved identity/scope, future episode-list refresh and upgrade policies remain outside this reconciliation. Migration 54 preserves existing episode links in the canonical many-to-many table and schedules reconciliation.

A MusicBrainz release-group request can match one complete, identified edition across ordinary music libraries. Its files must share the edition's MusicBrainz release ID and declare consistent `disc/total` and `track/total` positions covering every disc and track. Incomplete editions are never combined. Conflicting known recording identities or declared totals prevent completion; missing edition IDs or totals do not establish completeness. A completed, validated import also supplies its own coverage receipt, including explicitly reviewed files without those tags. That receipt remains valid only while every selected media file is available with the published fingerprint and no conflicting group identity. Missing files or catalog entries require attention; rescanning restored files recovers availability. Migration 55 indexes group identities and queues reconciliation of ordinary music libraries; run the worker after upgrading the API and workers together.

Manual **Series** requests can cover one episode or a season. Choose **Scope → Season**, enter the season, then list its exact episodes using numbers or ranges, such as `1-12, 14`. Specials use season 0. **Anime** supports the same seasonal scope or a single absolute episode. Duplicate, overlapping and descending ranges are rejected. A matching title and season joins an existing request only when its episode list agrees; **View episodes** shows the stored list and current availability. Web/Windows review displays at most 50 rows per page; Android/TV uses a virtualized list.

Manual imports compare files with the requested numbers, retain the complete expected catalog through partial imports and preserve the local series identity when metadata is edited. A mismatch requires import review; confirming a mapping cannot override a known, conflicting provider episode ID. Ordinary manual episode and season requests reconcile only with their verified import receipts: the original destination, fingerprint and current episode mapping must still match. After fulfillment, missing or replaced files require attention; restoring the original media and rescanning recovers availability. Unrelated files with a matching title do not satisfy these requests. Whole-series requests without a finite episode catalog and future episode-list updates remain unfinished. Migration 51 binds earlier explicit manual episode requests; this season workflow requires no new migration.

Search and resolution run in the worker. The API returns an operation ID; clients poll its state and can cancel an unfinished operation. Results belong to the originating profile, expire after 30 minutes, and are discarded if its session is revoked before publication. This transient operation record is distinct from the optional reusable provider response cache. Protected requests never use external metadata search.

## Request policy

Administrators configure **Settings → Request policy** in web/Windows and Android/TV. Choose a profile from any account, search or change pages when needed, then save its approval setting and request limit. **Auto-approve requests** permits that profile's requests to enter monitoring without administrator review; it is disabled by default. Administrator requests enter monitoring directly. Viewing-only devices require approval unless their selected profile has auto-approval enabled. Changing the setting does not approve previously pending requests until an authorized user requests that title again or an administrator reviews it. Joining a shared pending request can approve it only after the joining profile passes its request limit.

Limits accept whole numbers from 0 to 10,000 requests per rolling 24 hours. Zero prevents new requests; **Unlimited** removes the cap. Only administrators can create profiles. Ordinary users can still select their existing permitted profiles.

A new interest in a request consumes one slot. Repeating an active interest is idempotent, and withdrawing, cancelling or rejecting a request does not refund the charge. Rejoining a request already charged within the window does not charge it twice. Old usage expires after 24 hours; the displayed next-available time accounts for limits lowered below current usage. Saving a policy uses its revision: a conflicting editor preserves both drafts and must reload before saving again. Existing requests and playback remain available after a limit change.

Ordinary and protected requests use independent approval settings and budgets. An unlocked administrator can configure either policy for another profile. Policy responses contain settings and revisions, without request counts or activity. Auto-approval grants no access to another profile's protected requests or acquisition settings. Protected usage is available only to the currently selected, unlocked profile; ordinary counters and the administrator's profile directory do not include protected usage. Provider-created and manual requests share the same approval and accounting path. A provider operation that exceeds its budget finishes with `request_quota_reached` and does not retry automatically.

Migration 48 adds quota policies and a charge ledger, retaining charges from the preceding 24 hours of existing interests. Migration 49 adds administrator profile-browsing indexes. Migration 50 adds approval settings to the canonical `request_policies` table while retaining existing limits, revisions and charges. `GET /api/v1/requests/quota` returns the current profile's usage; `GET`/`PUT /api/v1/profiles/{id}/request-policy` manages a policy. Updates require `revision`, `daily_limit` (an integer or null), and the boolean `auto_approve`. Pass `protected=true` to use the protected policy. The usage endpoint does not accept a profile override. The bounded `/api/v1/request-policy-profiles` directory supports literal `query`, `cursor` and `limit` (1–100, default 50); continuations belong to the session and query.

## Release searches

Add a Newznab integration with its base URL and API key, then open **Requests → Find releases**. Foxytail reads the indexer's declared media search functions and categories before searching. Choose format, size, language, words, or release-group preferences to rank results; open **Selection reasons** to inspect matches and rejections. Group preferences use the indexer's `team` claim. Titles and editions require review before downloading.

Manual release searches require a running worker. `POST /api/v1/requests/{id}/release-search` returns `202` with an operation ID; inspect or cancel it at `/api/v1/provider-operations/{id}` using the initiating session. Closing the review leaves the search running. Use **Cancel search** to stop it. Migration 33 adds request-bound operations; restart the API and workers together and use the updated clients.

Saved selections are bound to the indexer settings and request used for their search. Search again after either changes. Migration 34 retains acquisition history but requires fresh searches for earlier selections. Immediate search schedules use the database clock.

Select a release and choose **Download release**; Foxytail picks the matching library. Preparation continues in a worker when the review closes or the browser navigates away; reopening Requests reconnects the initiating session to its pending operation. Use **Cancel submission** to stop preparation. Provider download URLs and credentials remain on the server. Selection expires after 24 hours; search again for fresh candidates.

`POST /api/v1/requests/{id}/releases/{release}/submit` returns `202` with an operation ID. Inspect or cancel preparation at `/api/v1/provider-operations/{id}`. A ready `download_queued` result contains an acquisition ID; it confirms local queueing. Manual NZB submission through `POST /api/v1/downloads/action` also returns `202` with an acquisition ID. Inspect its state at `GET /api/v1/acquisitions/{id}/submission`, or cancel it with `DELETE` before dispatch. Existing downloader entries use saved progress and indicate when that progress is stale.

Queued NZBs are encrypted and expire after 30 minutes. The worker checks the initiating session, request, provider settings, release selection and destination before dispatch. Requests move from Selected to Submitted when dispatch begins. The downloader keeps its queue across worker restarts. If the downloader rejects an NZB, the request needs attention and is retried automatically. Cancelling before dispatch returns the request to monitoring and restores its enabled search schedule. Migrations 35–36 preserve pending work; deploy the API, workers and clients together.

Use **Search schedule** to repeat searches every 5 to 1,440 minutes, optionally starting in the future. Each scheduled search starts with the first indexer in **Settings → Indexers** and moves to the next one only when an indexer has no matching release, has only releases that were already tried, or fails. Use the arrows there to change the order; a new indexer is added last. Search-only schedules refresh candidates for manual selection. To opt into acquisition, enable **Download matching releases automatically**; Foxytail uses an available library of the same type. Schedules survive worker restarts and sign-out. Cancellation, changed policies, revoked administration, and disabled indexers are checked before results are saved. Paused indexers are retried on the configured interval. Interested profiles receive a scoped search event.

Automatic selection requires a unique highest-scoring eligible release with a matching resolved IMDb identity. Incomplete result sets, missing identity or episode evidence, equal scores and absolute anime numbering remain for manual review. Available television episodes and future air dates are excluded; actual imported files still determine coverage and availability. Music requests and manual titles without a resolved supported identity need manual release selection. The worker rechecks the live schedule owner, generation and destination before retrieval and again before submission. Disabling automatic downloads cancels queued automatic preparation and unposted uploads; an already dispatched download continues. Search-only monitoring remains enabled. Active or uncertain acquisitions prevent another automatic or manual upload for the request, and a dispatched release identifier is not selected again automatically.

Schedule saves use the generation returned by inspection and return their committed schedule. A stale generation returns `409 search_monitor_changed`. Web/Windows and Android/TV preserve unsaved preferences and offer **Use saved schedule** or **Keep my changes** before another save. Migration 53 adds automatic acquisition authority and keeps existing schedules opted out and pending manual submissions session-bound. Upgrade the API, workers and clients together.

`MEDIA_RELEASE_HISTORY_DAYS` controls stored release-search retention, from 1 to 3650 days, with a default of 30. The worker removes expired, unselected candidates and empty searches in bounded batches. Candidates referenced by any manual or automatic acquisition remain as evidence, including failed or cancelled attempts. Active provider operations defer cleanup for their request; expired operations and their result snapshots are removed in bounded batches under their existing expiry policy. Cleanup does not remove requests, acquisition records, downloaded files or imported media. The 24-hour release selection and continuation deadline is independent of history retention. Restart the worker after changing this setting. Compose passes the same variable to its services. Migration 57 adds the cleanup indexes automatically on normal development startup; Compose uses its migrator.

Searches use the declared `movie`, `tvsearch`, or `music` function and fetch up to 100 results per provider page, respecting a smaller declared limit. **Find more releases** continues the saved query and preferences. **Next releases** and **Previous releases** browse stored results in pages of 50. Scheduled searches fetch one provider page per durable job, at least three seconds apart, and resume their saved offset after a worker restart. Automatic acquisition waits for a complete search; overlapping or changing result sets require review. Format matching uses release-name claims, and language/group matching requires explicit indexer attributes. Passworded and inner-archive results are rejected. Resolved IMDb identities and scoped season/episode parameters are used when the indexer declares those search parameters. Known conflicting identities or episode claims are rejected. Seasonal anime requests map absolute release numbers such as `Title - 01` or `Title Ep 01` to the requested episode order; absolute requests still require release review. Upgrade cutoffs, reusable global profiles, richer codec/edition policies, external notifications, automatic selection for other provider identities and protected-library indexer policies remain unimplemented.

Protected anime and movie requests are searched only for their owner while that profile is unlocked. They use the generic `search` function: anime covers the indexer's Anime subcategories plus XXX, and movies cover XXX. Each search sends the title and up to three distinct Latin-script aliases, such as romanized Japanese titles, and merges the first provider page of each query. Automatic downloads and imports require a protected library granted to the owner. Release events and request activity stay private to the owner.

Migration 56 changes `GET /api/v1/requests/{id}/releases` to a cursor envelope with `items`, the current `cursor`, `next_cursor`, and the latest search summary. It accepts `search_id`, `cursor`, and a `limit` from 1 to 100. Cursors bind the request, search filter, session and permissions; repeat the current cursor when returning to a page to retain its insertion snapshot. `POST /api/v1/requests/{id}/release-search/{search_id}/next` accepts the saved `offset` and returns a queued operation. Changed requests/indexer settings, stale offsets and searches older than 24 hours require a new search. Deploy the API, workers and clients together. Configurable search-history retention remains unfinished.

The adapter follows the [Newznab API](https://newznab.readthedocs.io/en/latest/misc/api.html). Tests use controlled indexer responses and an NNTP download fixture. One live commercial indexer has been qualified; see the implementation status.

Android and Android TV expose release review and Downloads after explicit administration consent during pairing. Configure integrations and libraries in web/Windows first. Native Downloads includes queue/history, pause/resume/cancel/retry, import review and manual NZB upload. Choose a request, use **Choose NZB**, then **Submit NZB**. The system document picker accepts UTF-8 NZBs up to 512 KiB without storage permission. Opening it while protected libraries are unlocked first locks the app. The selected document stays hidden until unlocking again; explicitly choose the protected request before submitting. Hiding protected libraries clears a selected document.

## Import review

Provider requests retain their resolved identity and expected episode or edition track list. Completed downloads are inspected before copying. Typed NFO identifiers and MusicBrainz tags establish identity; episode coordinates and disc/track positions establish coverage. A partial season stays pending while its verified episodes become playable. Availability requires every expected episode to have an accessible media file. Provider snapshots are applied to imported catalog entries without changing originals.

If identification is incomplete, open **Downloads → Review import** on web, Windows, Android or Android TV, check the destination library, select the files, review episode numbers, and confirm identity and coverage. Numbering from unambiguous filenames prefills the review; it does not establish identity or authorize copying. The inspected destination remains fixed. Mixed-season NFO files expose individual episode selections. Review is bound to the exact media, caption and associated television NFO bytes. Known conflicting identifiers, duplicate episodes, mismatched edition tracks, and provably incomplete albums cannot be confirmed away. Provider-supplied alternate import orders, future changes to a provider's episode list, and sample/runtime validation remain unfinished.

Before copying starts, **Reinspect files** discards the previous approval, reads the source again and creates a fresh review without importing. Old approval tokens become invalid even when the source is unchanged. An import already running, or any existing copy journal, prevents reinspection. After copying starts, preserve the approved sources and retry the same selection; changing that acquisition's approved files requires a new acquisition. Up to 100 discarded review digests are retained per acquisition.

Selected television imports preserve associated primary, per-episode and `tvshow.nfo` files through the same fingerprint-checked journal as media and captions. Shared series sidecars are copied once; sidecars belonging only to unselected videos remain at the source. Publication checks every copied asset and verifies the actual catalog mapping before availability. Existing administrator numbering is preserved; conflicting mappings stop publication of request availability.

Series and anime scans recognize `S01E02`, `S01E02E03`, `S01E02-E04`, `S01E02-S01E04`, `1x02x03`, and `1x02-1x04`. The `x` form requires a one- or two-digit season to avoid common video resolution labels. Anime also accepts explicit absolute numbering such as `Title - 012` and `Title - 012-014`; a `v2` suffix retains the episode number. A file may cover at most 100 episodes. Descending, fractional, conflicting, and oversized numbering remains unmatched. A series still needs an explicit identity from `tvshow.nfo`, provider metadata, or a reviewed mapping. Any explicit NFO numbering, including a partial season declaration, takes precedence over filename inference. Scans record inferred fields with file provenance and preserve originals.

## Local lyrics

Place a UTF-8 `.lrc` or `.txt` file beside its matching audio file, using the same filename stem. LRC files take precedence over TXT files and embedded `lyrics`/`unsyncedlyrics` tags. An invalid preferred sidecar reports an error; it does not substitute another source. Files are limited to 128 KiB, 10,000 lines and 4,096 characters per line; expanded repeated cue text is also bounded. Source files are read without modification.

LRC accepts `[mm:ss]` and one-to-three decimal digits, repeated timestamps, blank timed cues and `[offset:milliseconds]`. A positive offset advances the lyrics; a negative offset delays them, matching the [OpenLyrics timestamp implementation](https://github.com/jacquesh/foo_openlyrics/blob/main/src/lyric_data.cpp). Enhanced word timestamps and hour-prefixed timestamps remain unsupported. TXT files preserve plain text and blank lines; markup is displayed as text.

During music playback, open **Lyrics** in the web/Windows player or the native Music queue. On Android/TV, use Back to return from the native player to the queue; audio continues. Timed lines follow the actual playback position and seeks. **Refresh lyrics** rereads edits to a sidecar. Track changes retire the previous text; stopping playback or changing profiles clears it. Access requires the owner of a live playback session and its current library grant. Protected libraries do not expose this music endpoint. Lyrics providers and managed sidecar import remain unfinished. Installed emulator checks cover basic controls, timed cues and seeks; larger native lists, physical rendering and TV remote focus remain unqualified.

## Music sleep timers

Choose **Sleep timer** during music playback. Presets range from one minute to three hours; **Off** cancels the deadline. The timer counts elapsed time, including pauses, and follows track changes in the current queue. Expiry pauses playback once and saves progress; use the normal playback controls to resume. **Close player** on web/Windows and **Stop music** on Android/TV clear the timer, as do clearing its queue, starting another queue and changing the server/profile. Timers are local to the current listening session and are not restored after process exit or a browser reload.

Web/Windows use the client clock and recheck delayed callbacks when playback or the page resumes. A browser suspended by the operating system cannot run its timer until it resumes. Android/TV keep the deadline and pause command in the native music controller; React Native foreground polling only displays its state. Installed emulator checks cover timer selection/cancellation, a one-minute screen-off deadline and CPU wake-lock release on pause. Physical-device power management and timing accuracy remain unqualified.

## Library scans

The main Library view loads 50 items at a time and loads the next page as you scroll on web, Windows, Android, and Android TV. Pages retain the search; web and Windows also retain the selected library/favorites filter. Changing the search, profile, or protected-library scope clears the previous results. Library contents can change while browsing; refresh to include files added after the first page. Large-catalog performance qualification remains unfinished.

Search matches title words and alternate titles, including words entered in a different order. Substring searches also match alternate titles. Percent signs, underscores and backslashes do not act as substring wildcards. Migration 27 builds full-text and trigram indexes from existing titles and aliases; subsequent scans and metadata edits update them automatically.

The catalog API returns `next_cursor` when more items exist and `null` at the end. Send that value as `cursor` with the same search and filters. Continuations belong to the current server, session, profile and protected-library state; after changing those, start a fresh search. Page sizes range from 1 to 200. Removed items and new scan results do not shift the continuation boundary. The current API accepts cursor pagination only.

[Development measurements](benchmarks/catalog-development-20261014.md) record a 100,000-item traversal and mixed-query latency. Controlled reference-server qualification remains required.

Unchanged media reuse their stored probes and fingerprints. Cache revisions include file identity, size, and precise modification/change times, so same-size edits with restored modification times and replacement files trigger a fresh hash. Identical content can reuse its verified probe. Caption rescans use the same revision checks. Playback checks the source before serving it; a changed source becomes unavailable and queues a repair scan. Reopen playback after the worker finishes.

On Linux, a newly changed file waits until its change timestamp precedes the observed coarse clock before its revision is accepted. Linux can otherwise assign identical timestamps to successive writes, as described in the [kernel timestamp documentation](https://www.kernel.org/doc/html/latest/filesystems/multigrain-ts.html). Unchanged files require no wait. Capture stops after 250 ms if timestamps keep moving or lie ahead of the local clock; check active writers and filesystem clock synchronization before retrying. This does not qualify remote filesystems or filesystems that discard subsecond change times.

Migration 28 rebuilds these derived file and caption records through queued library scans. Upgrade the API and workers together and run the worker afterward. Existing playback sessions stop; installation identity, catalog IDs, metadata, favorites, and saved progress remain. Revision detection requires dependable filesystem identity and change times. Physical NAS mounts and filesystems with coarse or incomplete metadata still require qualification.

In **Settings → Libraries → Scan schedule**, enable automatic scans and choose an interval from 5 minutes to 30 days. Schedules are disabled by default. Enabled libraries also scan after filesystem changes settle for two seconds, with a maximum debounce of thirty seconds. A worker starts a reconciliation scan when it attaches to an enabled library, and keeps the saved periodic deadline for missed events and network storage. Scans share one durable job per library; changes during a running scan request another pass.

An unavailable root retains its catalog. The worker rechecks roots and enabled schedules every five seconds and reattaches when a root returns. Disabling stops new scheduled and filesystem-triggered jobs; an already queued scan can finish. Protected library schedules can be configured only while unlocked. Only one worker per database schema owns the watches. Events and watcher failures never log file paths or library names.

Native filesystem events can be absent on network mounts and WSL Windows mounts, and host watch limits can prevent registration. Periodic scans still run at the selected interval. Linux watches do not follow symbolic links; scan reads retain the existing storage checks. Tune Linux inotify limits for the library's directory count when registration fails. Registration and event recovery are verified separately from physical NAS/mount behavior. See the [notification library's documented limitations](https://docs.rs/notify/9.0.1/notify/#known-problems).

## Movies

Open **Movies** to choose an edition and file version, play an extra, or start a chapter. Edition preferences and resume progress belong to the active profile. A different edition starts with its own progress. Versions with different durations require **Play from start** when transferring progress would be ambiguous.

Put `movie.nfo` in a movie directory to group its versions and extras. It must declare a `<movie>` root and a title. Typed movie IDs can group files across directories within the same library; matching titles alone do not merge movies. Set a cut with `{edition-Director's Cut}` in the filename or Foxytail's `<edition>` NFO field. Without a declared edition the selector shows **Unspecified edition**.

Use `trailers`, `featurettes`, `deleted scenes`, `interviews`, `behind the scenes`, `scenes`, `samples`, `shorts`, or `extras` subfolders, or declare Foxytail's `<extra_type>` field in a file NFO. Accepted values are `trailer`, `featurette`, `deleted_scene`, `interview`, `behind_the_scenes`, `scene`, `sample`, `short`, and `other`. Only local files are played; Foxytail does not fetch or grant rights to trailers. An extra without a declared movie appears under **Review movie matches**, where an administrator can assign a movie from the same library. Audio-only files require an explicit extra classification.

Chapters come from the probed file, and invalid chapter metadata is excluded without disabling that file. A changed source invalidates its playback ticket; reopen the movie to select its updated version. Migration 26 cancels existing playback sessions while preserving saved progress. Run the worker after upgrading to index movie libraries queued by migration 24. Provider artwork, automatic matching, multi-part features and installed native control qualification remain unfinished. Directory/NFO conventions use the documented [Jellyfin movie layout](https://jellyfin.org/docs/general/server/media/movies/) and [Kodi movie NFO fields](https://kodi.wiki/view/NFO_files/Movies); the edition and extra fields above are Foxytail-specific.

## Local metadata and music queues

Place a UTF-8 NFO beside a media file with the same basename, such as `Film.mkv` and `Film.nfo`. The accepted roots are `movie`, `tvshow`, `episodedetails`, `album`, and `song`. Supported fields are `title`, `plot`, `year`, `genre`, `originaltitle`, `sorttitle`, `artist`, `album`, `track`, `disc`, `season`, `episode`, `absolute_episode`, `aired`, and typed `uniqueid` entries. Identifier namespaces include their entity, such as `tmdb:movie`, `tmdb:episode`, and `musicbrainz:release`; an NFO entry such as `<uniqueid type="tmdb" entity="episode">123</uniqueid>` declares both. When `entity` is omitted, the NFO root supplies it. Files are limited to 256 KiB and 10,000 XML nodes; DTDs, external entities, duplicate identifier types, and symlinks are rejected. Originals are never rewritten.

Scanning combines filenames, provider fields, embedded tags, and NFO fields in that order by default. In **Settings → Libraries → Metadata sources**, change the default choices or add a field rule. Saving schedules a worker merge of existing items without downloading metadata or probing media again. Administrator edits take precedence, and locked fields retain their values. Rescanning reads sidecar changes while reusing unchanged files' stored probes and fingerprints. Invalid sidecars leave an existing catalog entry intact. Administrators can edit titles and movie/music fields, inspect their sources, and restore the last 100 recorded metadata changes from **Edit metadata**. Clearing a field persists through refreshes and later edits; **Use sources** removes that field's override and lock. Restoring a revision creates a new administrator override, including cleared fields and identity mappings. Protected metadata and its history require the library to be unlocked.

Add TMDB, MusicBrainz, or AniList under **Integrations**, then choose a provider and an explicit movie, series, or recording ID in **Edit metadata → Provider**. TMDB uses its API read access token, not a v3 API key. MusicBrainz requires a contact email; REST configuration also accepts an HTTPS contact URL in `options.contact`. MusicBrainz and AniList public metadata calls do not need an API key. With TMDB enabled, each library scan also fetches title details for movies and series that carry a TMDB ID: overview, tagline, genres, tags, certification, rating, cast, crew, studios and trailer. Details are refreshed after 30 days; your NFO and edited metadata take precedence for overview and genres. Movie/TV, recording, artist, release, and release-group IDs remain typed references; only compatible item identities can be merged. Protected libraries remain local-only.

Response caching is disabled by default. Set a duration from 0 to 86,400 seconds only when the provider permits caching; `no-store`, `no-cache`, and shorter `max-age` responses take precedence. A shared Redis gate coordinates requests across integrations and workers; provider quota headers and `Retry-After` control pauses, and repeated failures open a temporary circuit. Refresh failures preserve catalog metadata. Credits retain provider attribution when its metadata remains after an integration is disabled. See [third-party notices](THIRD_PARTY_NOTICES.md) for the data and branding terms. AniList's real HTTPS fetch, merge, GraphQL health check, typed search, and absolute-episode request resolution passed locally; TMDB and MusicBrainz live qualification remains outstanding.

The web and Windows music screen can play a playlist, append tracks to a persisted queue, and resume the queue after signing in again. Repeat controls affect completion; manual skips still advance when repeating one track. Shuffle persists the reordered queue and keeps the current track selected. Browser audio uses an audio element and exposes play, pause, seek, previous/next, and stop through Media Session controls where the browser supports them. Queue restoration does not start playback automatically. Android/TV now use the same persisted queues and navigation rules. **Play album**, **Play playlist**, and **Add to queue** prepare native music playback; **Play queue** resumes the saved track position. Repeat and shuffle changes preserve the server's queue order. An ordinary music service owns track preparation, transitions, progress saving, ticket renewal, and media controls while the UI is backgrounded. Upcoming preparation is bounded, and server/profile changes reject stale requests. Queue writes require their current revision; refresh after a conflicting change.

Installed background playback is being qualified locally with the [native music test harness](NATIVE_TESTING.md). Gapless timing, offload, Bluetooth/routes, physical TVs, notification permission behavior, and playback resumption after process death remain unqualified or unfinished.

## Smart playlists

In **Music → Playlists**, choose **Smart** and add rules for library, title, artist, album, release year or favorites. Choose **All rules** or **Any rule**. Artist rules can restrict the credit role. Membership follows the current catalog, favorites, file availability and profile grants; protected libraries are excluded. Use **Reload playlist** to refresh an open playlist.

A smart playlist supports 1–16 rules and returns at most 10,000 tracks. Narrow the rules before playing a result that exceeds that limit. Manual playlists retain their chosen track order. Smart playlists use title order and cannot be edited by adding or removing individual tracks.

Migration 46 applies automatically and adds revisions to playlist edits and deletion. Deploy the current clients and API together: creation requires an explicit manual or smart definition, updates require the current revision, and deletion requires its revision query parameter. A conflict preserves the local draft; reload the playlist before submitting another edit.

Playlist browsing returns one page at a time. Search and previous/next controls appear when needed; changing pages preserves the open playlist. The list API returns `{items, next_cursor}` and accepts `query`, `limit` (1–200, default 50) and `cursor`. Search treats wildcard characters literally. Continuations belong to the current session, profile and search. Migration 47 adds the browsing index; deploy matching clients with this API response.

## Music libraries

Music now has artist, recording, release-group, album-edition, disc, and credit records. Browse **Music → Artists → Albums**, then play an album or an individual track. Album playback uses the persisted queue in disc/track order in all clients. Large native queues and gapless playback still require qualification.

Scans read common case-insensitive tags, MusicBrainz identifiers, track/disc numbers, and classical credits. Structured `artist_credits`, `album_artist_credits`, `composer_credits`, `performer_credits`, `conductor_credits`, and `producer_credits` metadata accepts names, optional artist IDs, credit joinphrases, and optional canonical names. Recording titles remain separate from edition track titles. Metadata edits, field policies, and history restoration update the music catalog transactionally. Files are retained; a scan marks a removed file unavailable and hides it from album playback.

The new migration creates the music catalog and schedules indexing of existing music libraries. Run the worker to process those jobs. Read APIs use bounded pages and continuation cursors, enforce library grants, and exclude protected libraries.

Administrators can use **Edit artist** and **Edit album** in web/Windows and Android/TV. Artist names and album titles, editions, catalog numbers, labels and years have independent saved edits. Clearing an optional field keeps it empty; **Use source**, then **Save**, follows its current source value. Artist name edits preserve the names credited on individual tracks. Edits survive rescanning and do not rewrite media files.

**History → Undo edit** restores the saved edits from before that change; fields without an edit use current source values. Save or close an unfinished draft before undoing history. If another editor or source refresh changes the entry, the rejected save preserves the draft. **Discard edits and reload** loads the current entry. Migration 60 preserves existing entity IDs and metadata, records per-track sources and edit history, and schedules existing music libraries for reindexing. Source selection uses a stable track order, prefers explicit canonical artist names and does not replace a populated album field with an omitted value from another track.

`GET`/`PUT /api/v1/music/metadata/{kind}/{id}` supports `artist` and `release`. Updates require the current `revision` and an `overrides` object: omitted keys follow source values, and null clears an optional field. The administrator-only `/history` endpoint returns up to 50 entries and an optional `next_cursor`; `POST /history/{history_id}/restore` requires the current revision. Conflicts return `409 music_metadata_changed`. Each operation rechecks the session, administration and ordinary music-library visibility inside its transaction.

Local release identity uses the album folder and supplied album/edition/catalog information; MusicBrainz IDs link known recordings and editions within a library. Without a release-group ID, a known release has its own group. Edits belong to an entity UUID; changing identifying tags can move a track to another entity without transferring those edits. Identity merge/unmerge review, release-group/recording editing, first-class artist/release provider fetching and source-conflict review, file-version deduplication, artist artwork providers, external lyrics providers, managed lyric imports, loudness normalization, and device qualification remain outstanding.

## Playback tracks

The web and Windows players offer audio and subtitle choices for the selected media file. Android and Android TV provide **Tracks** inside their native playback screen, with **Audio**, **Subtitles**, and **Subtitle delay** where relevant. Audio changes preserve compatible video, remuxing or converting audio when necessary. Changing tracks preserves the playback position and revokes the previous session before opening its replacement.

Embedded SubRip, WebVTT, mov_text, and plain text subtitles are delivered as ticket-protected WebVTT. Adjacent UTF-8 `.srt` and `.vtt` files appear after a library scan. Use the video's basename, such as `Film.en.forced.srt` beside `Film.mp4`; optional language, `default`, `forced`, `sdh`, and trailing `hi` suffixes supply track labels. A bare `hi` language suffix denotes Hindi. Matching uses the longest known video basename in the same directory and binds each selection to its media file. Limit each file to 32 adjacent subtitles, each at most 8 MiB; exceeding the count excludes that file's external captions. Oversized or unreadable captions are excluded without blocking the video; invalid UTF-8 and unsupported styled captions are unavailable.

Set **Subtitle delay (seconds)** and select **Apply delay** while a subtitle is selected. Positive values delay captions; negative values advance them. The range is -600 to 600 seconds. Changes preserve playback position and cancel the replaced session. Cues that finish before zero are removed; partially overlapping cues begin at zero. WebVTT cue identifiers, positioning, basic markup and inline timestamps are retained. Source files remain unchanged.

Preparation runs in the bounded playback worker, with a 60-second limit and an 8 MiB output limit. GET, HEAD, and Range requests enforce the same grants, unlock lifetime, cancellation, and device revocation as media delivery. Sidecar contents are checked against the selected source fingerprint even when cached captions already exist. Removal or a changed source prevents delivery. Windows uses browser playback for selected text subtitles.

Completed downloads import adjacent UTF-8 SRT and WebVTT captions with the selected video files, including single-file completions. **Review import** lists each video's captions. Association uses the same basename rules as library scanning; unrelated captions and captions belonging to unselected videos remain at the source. Invalid captions, styled WebVTT, ASS/SSA, and font files are excluded. More than 32 adjacent text captions stops the import before copying.

Caption contents are included in the approved manifest. A changed or removed caption prevents retry; restore the approved source before retrying. Destination collisions preserve the existing file. Once copying starts, retries must retain the same media selection. Copies and originals are verified independently, and captions become available after the worker scans their imported video.

Android/TV now prepare, renew, save progress, and retire video sessions natively. Ordinary video can continue after returning to the library; **Open player** reopens its screen, and **Stop video** stops that playback instance. Protected video remains in a secured foreground screen and stops when its unlock ends or it leaves the foreground. Native track preparation and privacy contracts pass the [protocol tests](NATIVE_TESTING.md); installed dialogs, rendering, focus, and hardware paths remain unqualified.

ASS/SSA, bitmap subtitles, WebVTT CSS style blocks and embedded fonts remain unsupported. They are not flattened into plain text. Font imports and full subtitle fidelity still require implementation or device qualification.

API clients can inspect `/api/v1/items/{id}/tracks`, then supply `file_id`, `audio_track`, and either `subtitle_track` or `subtitle_file_id` to the playback plan/session endpoints. Embedded indices are the file's ffprobe stream indices; external IDs come from `sidecars`. Track selections require `file_id`. Omitting both subtitle selections turns captions off. `subtitle_offset_ms` is an integer delay in milliseconds and requires a selected subtitle when nonzero.

## Worker workloads

Workers reserve separate installation-wide capacity for playback preparation, downloader reconciliation/submission, provider operations, artwork fetching/repair, library scanning/imports, and maintenance. Expired-job recovery has its own capacity. Additional worker processes share these limits through PostgreSQL advisory locks. A blocked scan or artwork request does not occupy the provider or downloader slot.

Each execution workload claims eligible jobs in order of availability, creation time and ID. Running jobs renew a sixty-second lease every fifteen seconds. Dispatcher lock waits are limited to two seconds, statements to four seconds and control operations to five seconds. Domain recovery attempts each domain separately with a five-second deadline and scans at most one hundred exhausted jobs per batch. These limits do not bound the duration of a scan or import; work within the same workload remains serialized.

Migration 61 classifies existing jobs and preserves their execution leases, attempts and pending reschedules. Stop all workers before upgrading, apply migrations, and restart the API and workers on the same build. Upgrade tests and workload isolation checks require the configured PostgreSQL and Redis services. Global GPU/VRAM accounting and measured throughput limits remain unfinished.

## Playback cache

Generated HLS and captions are shared within a library when source bytes, selected tracks, caption contents/delay, transforms, FFmpeg build, and encoder policy match. Tickets and authorization remain specific to each playback session. A second viewer can keep preparation running after the first leaves. Completed renditions can play while new video conversion is disabled. Missing or changed cached assets request a new generation; originals remain untouched.

Configure these values identically on the API and workers:

| Variable | Default |
| --- | --- |
| `MEDIA_CACHE_MAX_BYTES` | `10995116277760` (10 TiB) |
| `MEDIA_CACHE_MIN_FREE_BYTES` | `268435456` (256 MiB) |
| `MEDIA_CACHE_RETENTION_SECONDS` | `86400` (one day) |

Local JPEG and PNG artwork is indexed during a library scan. Within the media file's directory, selection uses `<filename>-poster`, `<filename>`, `poster`, `cover`, then `folder`, with `.jpg`, `.jpeg`, then `.png` for each name. Names are case insensitive. A selected invalid sidecar is rejected; it does not cause another source to be substituted. Without a sidecar, a JPEG or PNG attached-picture stream supplies embedded music artwork, preferring a tagged front cover. The probed media revision must still match before and after extraction. Rescan after changing or removing an image. Remote URLs in NFO files are not fetched.

Movie artwork uses the first available main version, ordered by edition name and file path. Album covers use the first available track, ordered by disc, track and path. Series posters use `poster`, `tvshow`, `folder`, then `cover` in the locally identified series directory; an episode image does not become the series poster. Artist portraits use `artist.jpg`, `artist.jpeg` or `artist.png` in a directory matching the credited artist's normalized name. The available tracks under that directory must identify exactly one artist with that name. Ambiguous names and absent portraits are omitted. Album covers do not become artist portraits.

Administrators can open **Artwork** in an item's metadata editor or a movie, series, album or artist view. **Local** uses the scan rules above, **None** hides that resource's image across profiles, and **Provider** saves an explicitly chosen provider image. Source choices persist across scans. Local selection queues a rescan; hiding does not scan the media library. Provider replacement runs as a session-owned, cancellable operation and preserves the previous image and preference until publication succeeds. Reopening the editor resumes a pending operation from the same session. Title search supports provider paging; TMDB also accepts an image language. Known catalog identifiers and manual provider IDs are available. Item and entity choices are independent.

Configure the provider in Settings first. TMDB supplies movie and television posters using its [configuration-based image URLs](https://developer.themoviedb.org/docs/image-basics). AniList supplies anime covers. MusicBrainz album editions and release groups use the [Cover Art Archive front-image service](https://musicbrainz.org/doc/Cover_Art_Archive/API); artist portraits currently support Local and None. A MusicBrainz integration requires a contact address or HTTPS contact URL. Provider credits remain available while a selected image uses them, including after disabling its integration; Credits includes the TMDB logo and attribution in web/Windows and Android/TV clients. Provider content retains its own rights and terms.

Selected provider images are saved library metadata snapshots. The worker revalidates every HTTPS redirect against public addresses, sends no API bearer token to an image host, caps input at 16 MiB, and applies the same image limits and normalization as local artwork. Image responses declaring `no-store` or `no-cache` are rejected. Corrupted selected images queue repair from their selected provider; disabling or changing that integration prevents repair until it is configured again or the administrator chooses another source. In-flight provider operations and repairs stop when their selection, configuration or access scope becomes invalid.

Protected libraries offer Local and None. Converting a library to protected invalidates pending artwork choices, removes provider references and images, and resets a selected Provider preference to Local. Rescan to index its local artwork. Remote artist images, automatic provider artwork refresh and library-wide source precedence are not implemented. Migrations 42–43 add persistent choices and indexes; upgrade API, workers and clients together.

Workers normalize artwork to a metadata-free JPEG of at most 512 × 768 pixels and 512 KiB. Sidecars must be at most 16 MiB, at most 8192 pixels on either axis and at most 16 megapixels. Originals remain read-only. Derived files live under `MEDIA_DATA_ROOT/artwork/<server_id>/<library_id>` and are deduplicated within a library. The worker reserves actual output bytes before writing and respects `MEDIA_CACHE_MIN_FREE_BYTES` on the artwork filesystem. Scans reconcile their own library directories. A deduplicated worker job reconciles the installation every ten minutes, after pending scans and imports. Database accounting retains removed-library files until physical cleanup succeeds. Mount this directory read-only on the API and writable on workers, separately from media and streaming output. It can be regenerated from source artwork after restoring the database and media.

Catalog and entity responses include an optional `artwork` reference containing `kind`, `id` and `fingerprint`. Fetch it through `GET /api/v1/artwork/{kind}/{id}`, where kind is `item`, `movie`, `series`, `release` or `artist`. This authenticated endpoint returns bounded JPEG data with private, nonpersistent responses and repeats access checks after reading the file. The web and Windows clients load images as they approach the viewport; Android loads mounted rows. Image data is scoped to the active server session, removed with its view and discarded after a late response to a cleared view. Protected artwork uses the library's grant and unlock checks. Native image-pipeline caches are cleared on protected-scope closure. Migration 41 introduces entity references; upgrade the server, workers and clients together, then rescan existing libraries to index their entity images. Installed emulator tests qualify image-pipeline cache clearing through explicit hide and server device revocation in both APK variants. Physical devices, other session transitions and in-flight decode races remain unqualified.

Admission reserves estimated output space before queueing work. Completed output is charged at its actual size. Under pressure, the worker removes the oldest unused output; active sessions protect their artifacts. Expired, abandoned, interrupted and unregistered output is reconciled within the installation's namespace under `MEDIA_DATA_ROOT/cache/<server_id>`. Libraries and the download folder cannot overlap the cache. Cleanup rejects symbolic-link roots and uses Rust's [removal behavior](https://doc.rust-lang.org/std/fs/fn.remove_dir_all.html), which does not traverse symbolic links inside a directory being removed.

Keep the API and workers on the same FFmpeg build and video encoder policy. A mismatch stops preparation. Changing the executable while a process is running also stops new preparation; restart the API and workers together after replacing it. Completed output remains readable through its active tickets. The API needs read access to the shared cache; only workers create or remove its files. Space checks use the cache filesystem when it is mounted separately. Running output is measured once a second; use a filesystem quota for a hard storage boundary because encoder bursts and other processes can consume space between checks.

Migration 29 stops existing playback sessions and removes their old preparation jobs. The worker removes recorded obsolete session directories while preserving installation identity, metadata, favorites and saved progress. Reopen playback after upgrading the API and workers together. Unregistered directories outside the current server namespace require separate review; they are not deleted automatically.

The [container cache checks](../tests/containers/README.md) exercise the actual production image over verified HTTPS, with read-only media and an API that cannot write the cache. They record the image digest and pipeline fingerprint, and reject images built from a different preparation pipeline.

With the same test environment and production image, `pnpm test:containers:artwork` verifies real local item, movie, series, album and artist images, private delivery, accounting and separate API/worker artwork permissions. It creates isolated test storage and records its image digest in `test-results/container-artwork-*.json`.

`pnpm test:containers:provider-artwork` additionally requires public AniList API/CDN access and verifies persistent choices, matched identifiers, queued replacement and protection conversion over trusted HTTPS. The live Rust qualifications are `cargo test --locked -p media-server --test artwork_selection public_anilist_artwork -- --ignored` and `cargo test --locked -p media-server --test artwork_provider_live -- --ignored`. The latter uses the public Cover Art Archive documentation's example release and a reserved test contact URL; configure your own real contact for normal MusicBrainz use. Set `E2E_LIVE_ARTWORK=1` to include the live AniList browser workflow. Standard CI excludes those two live Rust cases and leaves the live browser case skipped; deterministic preference, ownership, cancellation, privacy and shared-model checks remain in CI.

## Container caption tests

Generate synthetic video and caption fixtures with an independently supplied FFmpeg that includes `libx264`:

```sh
node tests/deployment/create-subtitle-fixtures.mjs test-results/container-captions
```

The output directory must be new. Copy its three files into `Movies/TV` inside a worker-readable folder under `/data/media`. Set `COMPOSE_TEST_VIDEO_ROOT` to the container folder that contains `Movies`, and supply `COMPOSE_TEST_URL`, `COMPOSE_TEST_CA`, `COMPOSE_TEST_USERNAME`, and `COMPOSE_TEST_PASSWORD` in the environment. The URL must use HTTPS and the CA must verify its certificate. Run:

```sh
node --test tests/deployment/subtitles.test.mjs
```

This checks worker scanning, SRT conversion, positioned WebVTT, subtitle delays, authenticated media tickets, GET/HEAD/Range delivery, and cancellation. It creates a read-only library named **Container captions** in the selected test server.

## Hardware

Set `MEDIA_HW_ENCODER` to an installed, licensed encoder (`h264_amf`, `h264_nvenc`, `h264_qsv`, or `h264_vaapi`). Run `media-server admin diagnose` to exercise synthetic H.264 decoding, GPU scaling, encoding, and output validation. Workers refuse a configured encoder whose sample fails. Passing this sample qualifies that sample only; codec profiles, HDR, subtitle fidelity, zero-copy operation, throughput, and power still require the documented device tests.

Hardware encoding needs Plus. On Free, conversions use the software encoder. Software H.264 conversion is off unless `MEDIA_ALLOW_CPU_TRANSCODE=true` and the supplied FFmpeg binary includes `libopenh264`. The container build uses OpenH264 for software encoding and zimg (`zscale`) for HDR tone mapping; it excludes GPL encoders such as libx264. Software conversions are limited to 1920 × 1080. Hardware device access and driver installation are operator responsibilities.

For the Windows AMF API regression, configure the database/Redis environment, FFmpeg/ffprobe paths and the three `NATIVE_TEST_TLS_*` certificate paths described in [native testing](NATIVE_TESTING.md). The server certificate must cover `127.0.0.1`. Run from the repository root:

```powershell
$env:MEDIA_HW_ENCODER = "h264_amf"
$env:E2E_ALLOW_CPU_TRANSCODE = "false"
$env:NATIVE_TEST_ORIGIN = "https://127.0.0.1:18716"
$env:NATIVE_TEST_BACKEND_PORT = "18187"
pnpm test:hardware:amf
```

This starts isolated compiled test processes, applies migrations in a temporary schema, scans a moving-pattern source, verifies actual 720p HLS frames and ticket cancellation, then removes the schema. It retains media hashes and diagnostics in `test-results/hardware-amf/`. It requires a working AMF device and does not qualify performance, HDR or client playback.

## Docker Compose

`scripts/setup-local.sh` generates private secret files without overwriting existing keys. Set `MEDIA_PUBLIC_BASE_URL` and provision writable data directories for UID/GID 1000, then run:

```sh
docker compose config --quiet
docker compose up --build -d
docker compose exec -e MEDIA_BOOTSTRAP_PASSWORD server media-server admin bootstrap
```

The stack creates separate migrator/runtime database roles. Migration uses the precreated schema without requiring database creation privileges. Runtime roles can read installation identity and migration records but cannot change them or create tables. Only the worker has writable media access; the API mounts originals and derived media read-only. The web proxy listens on loopback port 43995; place an HTTPS proxy in front of it. PostgreSQL and Redis have no published management ports.

The host secrets directory has mode `0700`. Individual files use `0444` so the container users can read their assigned mounts; other host users cannot traverse the directory. [Compose mounts file secrets directly](https://docs.docker.com/reference/compose-file/services/#secrets), so per-mount ownership settings do not change their host permissions. Keep the directory private when moving or restoring it.

The optional VA-API override is `deploy/compose.vaapi.yaml`. Set `MEDIA_RENDER_GID` to the device's render group. Driver-specific hardware workflows still require qualification; do not expose every host device or use privileged containers.

The server keeps its PurePortal licence in `MEDIA_DATA_ROOT/licence`; the API mounts it writable and the worker reads it. The server refreshes it daily and when the Plan page opens. An installation without internet access can import the licence file downloaded from its PurePortal Account under **Settings → Plan**. `PUREPORTAL_ACCOUNT_URL` selects another PurePortal Account origin for the plan and for PurePortal sign-in, and `PUREPORTAL_ACCOUNT_ENV=test` selects its test environment.

Server image builds default to two Cargo jobs. Use `--build-arg CARGO_BUILD_JOBS=N` when building with a different memory budget.

`/health/live` reports process liveness. `/health/ready` checks PostgreSQL and Redis within one shared two-second deadline, returning 503 on failure or expiry. The local `media-server healthcheck` command uses `MEDIA_LISTEN`, probes wildcard IPv4/IPv6 listeners through the matching loopback address and keeps the port. It requires a successful response within three seconds, bypasses HTTP proxies and rejects redirects.

Music queue mutations return the updated queue and revision. `POST /api/v1/music/queue/navigate` applies select, advance, repeat, and shuffle actions atomically. SDK requests carry `X-Foxytail-Profile` after authentication; the server rejects a mismatched selected profile. Playback sessions retain their originating profile, and `music_only` plans exclude protected or non-music items throughout delivery.

## AI

Administrators set up AI under **Settings → AI**: the provider and model the assistant uses, and an API key for OpenAI, Anthropic or OpenRouter (or OpenRouter's sign-in), or a sign-in to their own Codex, Claude Code or GitHub Copilot subscription. The server installs and signs in the CLIs, the worker runs them; Foxytail never reads the CLI's credentials.

A Claude sign-in lasts about four weeks. For a whole year, run `claude setup-token` on any computer with Claude Code and paste the token under **Claude Code**; it is stored encrypted. Administrators get a notification 10 days before the sign-in or the token ends.

| Variable | Meaning |
| --- | --- |
| `PUREPORTAL_AI_CLI` | `enabled` (default) or `disabled`. Instances PurePortal hosts set `disabled` and offer API providers only. |
| `PUREPORTAL_AI_CLI_HOME` | Directory for CLI sign-ins, one subdirectory per CLI. Default: `MEDIA_DATA_ROOT/ai/homes`. |
| `PUREPORTAL_AI_CLI_INSTALL_DIR` | Where missing CLIs are installed. Default: `MEDIA_DATA_ROOT/ai/tools`. |
| `PUREPORTAL_AI_CLAUDE_PATH`, `PUREPORTAL_AI_CODEX_PATH`, `PUREPORTAL_AI_COPILOT_PATH` | Absolute path to a CLI you installed yourself. |

Both defaults live in the `data` volume, so sign-ins and installed CLIs survive container updates. Set the variables on the server and worker services.

## Clients

Build Windows with `pnpm --filter @foxytail/windows build`. The Tauri shell ships its local web assets and denies remote navigation and remote IPC. Configure `MEDIA_MPV_EXECUTABLE` to a separately audited mpv binary for native D3D11 playback. The binary is not redistributed in the installer. Compatible media uses browser playback if native startup fails, after the native player has stopped. Playback details identify the active player and the reason for a change. The native relay refuses upstream redirects. Native rendering and installer signing remain release gates.

Build phone and TV APKs with the Android Gradle wrapper and tasks `assemblePhoneRelease assembleTvRelease`. Release signing uses `ANDROID_KEYSTORE`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`; unsigned development builds are not release artifacts. The app uses Media3's native player surface and Keystore-encrypted device credentials. Phone/TV feature coverage and physical-device qualification are tracked in the status document.

Set `ANDROID_HOME` to the Android SDK directory before running Gradle.

Release packaging needs `THIRD_PARTY_NOTICES.md` in the repository root; the Release workflow generates one per artefact. With `pureportal-kit` checked out next to this repository, run `pnpm licenses:notices` for Android, and add `--cargo Cargo.toml` for the server image or `--cargo apps/windows/src-tauri/Cargo.toml` for Windows (needs `cargo-about`). Android release builds also ship a Gradle dependency licence report.

Google Play builds set `FOXYTAIL_DISTRIBUTION=play` for Gradle. They buy Plus through Google Play, leave out YouTube, and resolve `io.pureportal:pureportal-play-billing` from the kit's GitHub Packages Maven repository with `GITHUB_ACTOR` and `NODE_AUTH_TOKEN`. Build the Microsoft Store web assets with `pnpm --filter @foxytail/windows build:msstore`; that build buys through PurePortal checkout and leaves out YouTube.

The native connection screen saves server names and HTTPS addresses locally; tokens remain encrypted in Android Keystore storage and are bound to the server identity and exact address. Changing an address discovers and checks its identity before reading a credential. A new address requires its own pairing. Forgetting a server removes all its saved addresses and local credentials; cancelling preserves them. Existing development builds using the previous credential format must forget the saved server and pair again. Corrupt saved-address storage requires the explicit reset action, which also removes local credentials.

Debug builds bundle their JavaScript and run without Metro. For HTTPS testing with a private development CA, install its certificate into the test device's user certificate store. Debug builds trust those certificates; release builds trust system certificate authorities. Both validate TLS and reject cleartext traffic. Run `testPhoneDebugUnitTest testTvDebugUnitTest` for local protection/URL tests and `connectedPhoneDebugAndroidTest connectedTvDebugAndroidTest` for installed client startup and origin validation.

## LAN discovery

Discovery is opt-in. Run the announcer on the host whose local interface can reach the clients, separately from the API/worker containers:

```sh
cargo run --release --locked -p media-server -- announce \
  --origin https://media.example --address 192.168.1.10
```

Replace the URL and interface address with the server's HTTPS origin and an address assigned to that host. For a private CA, add `--ca /etc/foxytail/lan-ca.pem`; this file contains the CA certificate, not its private key. The announcer needs no database or Redis credentials. It verifies the HTTPS discovery endpoint without redirects before publishing `_foxytail._tcp.local.` on the selected interface. Advertisements contain only the public installation ID, name, API version and origin. It checks the descriptor every minute and stops if verification fails or the identity/name changes. Ctrl+C withdraws the service; Unix hosts also handle SIGTERM.

Choose **Find servers** in Windows, Android or Android TV, select a result, review the URL and choose **Connect**. Selection does not save an address or read a credential. Connect verifies the HTTPS endpoint and advertised identity before using the existing pairing or restoration flow. Searches stop after twelve seconds, on cancellation and when the native chooser closes. Android also stops searching when the app backgrounds. A discovery result is never an authentication decision.

Allow local UDP 5353 multicast on the selected interface. Ordinary Docker bridges, routed networks and VLANs may prevent discovery; manual HTTPS URLs and QR/device-code pairing remain available. Run the announcer on the appropriate host network rather than changing the API container's network mode or privileges. Browser web clients use manual URLs/QR; they do not scan the network. The current Android target is API 36. Raising it to API 37 requires qualification of Android's [local-network permission or system picker](https://developer.android.com/privacy-and-security/local-network-permission).

On a Linux Docker host, set `FOXYTAIL_DISCOVERY_ADDRESS` in the ignored `.env`, then include the optional announcer file:

```sh
docker compose -f compose.yaml -f compose.discovery.yaml up -d --build
```

Only the announcer uses host networking. It runs without root, added capabilities, database credentials, media mounts or secrets. The configured HTTPS origin must be reachable and trusted from that container; mount a private CA read-only and add `--ca` to its command when needed. Desktop Docker networking and physical LAN behavior require separate qualification.

## Verification

### Series and anime

Add a library of type `series` or `anime`. Use the Series tab to browse seasons, specials, episode versions, and absolute numbering. Play next resumes an unfinished file or chooses the earliest unwatched episode in the selected order. Specials are excluded from automatic next-up. An unavailable next episode stays visible instead of advancing past the gap. Shuffle plays all episodes on disk in random order, including watched ones; specials are excluded.

Movies and Series both offer **All**, **Movies**/**Series**, and **Anime** tabs once both kinds of titles are present. Anime covers titles whose TMDB details list Animation with Japanese as the original language, plus every series in an `anime` library, so anime films can stay in an ordinary movie library. With more than one library, choose one under the filters.

Play next starts a server-persisted episode queue. Resume queue continues its saved cursor after closing the player or reloading the client. Completed files mark all their mapped episodes watched before playback advances; combined files are played once. Missing episodes stop automatic playback. Previous/next controls navigate explicitly without marking skipped files watched. Starting the queue on another client takes over playback and cancels the old session. Editing its custom order stops that queue until Play next rebuilds it. Android and Android TV own queue advancement, track-session replacement, progress, and cancellation in the native player. These paths have real-server protocol coverage; installed playback and remote controls remain unqualified.

Place `tvshow.nfo` in a series directory, with its title and optional namespaced series identifiers. Episode sidecars use the video's basename and `.nfo` extension. A single `episodedetails` root may contain repeated `episode` and `absolute_episode` elements. Conventional episode numbers require a season; zero denotes specials. When both numbering systems are present, their lists must have equal lengths and each pair refers to the same canonical episode.

For separate episode metadata, use the [current Kodi episode NFO convention](https://kodi.wiki/view/NFO_files/Episodes): `Combined.mkv`, `Combined-S01E12.nfo` and `Combined-S02E01.nfo`. Each sidecar has one `episodedetails` root and a title. The suffix supplies its season and episode; XML coordinates, when present, must agree. Each episode retains its own title, plot, aliases, air date (`aired`), optional year/genres, absolute alias and typed identifiers. Combined files may span seasons. Multiple XML roots are rejected. A single global episode identifier cannot describe several episodes.

Separate sidecars must cover the primary NFO or recognized filename numbering completely to establish that file's authoritative numbering. Partial sets supplement episode metadata without promoting unclaimed filename coverage into import evidence. Conflicting per-episode identities across file versions require review. Titles and air dates follow the library's field source policy; explicit administrator clears take precedence. Episode titles and aliases are searchable without duplicating their full metadata in every catalog summary.

Each XML file is limited to 256 KiB. At most 100 episode sidecars, 2 MiB of associated raw NFOs and 1 MiB of parsed NFO metadata are accepted per video; acquisition-wide parsed NFOs are limited to 8 MiB and the complete manifest to 16 MiB. ASCII case-insensitive duplicate filenames and duplicate coordinates are rejected; a directory accepts at most 100,000 NFO files. Scans reuse unchanged media probes while rereading sidecars.

```xml
<tvshow><title>Example Series</title><uniqueid type="tmdb" entity="tv">123</uniqueid></tvshow>
```

```xml
<episodedetails>
  <title>Combined episode</title>
  <season>1</season><episode>1</episode><episode>2</episode>
  <absolute_episode>1</absolute_episode><absolute_episode>2</absolute_episode>
</episodedetails>
```

Anime series identifiers use the provider's entity type, for example `<uniqueid type="anilist" entity="anime">123</uniqueid>`. Absolute-only episodes do not require a season. A local directory anchors series without external identifiers; equal titles alone do not merge directories. `showtitle` supplies a series title for an episode that carries an explicit series identifier.

Files with missing or conflicting identities or numbering appear under Match files for administrators. Choose an existing series in the same library or create one, then enter the season and comma-separated episode numbers. Corrections are retained through rescans and can be restored through metadata history. A completed combined file marks every mapped episode watched; per-episode time segments are not implemented. Episode responses include at most 32 playable file versions; larger version sets are not yet browsable.

Administrators can create named episode orders, group library episodes into an entry, repeat an episode in multiple entries, edit display numbers/titles, and reorder entries. The Skip in next-up option excludes that entry from automatic selection. Display orders preserve original file numbering and mappings. Each profile's selected order persists on the server. Saving an older revision fails instead of replacing a newer edit; paging and next-up also reject a changed order. An order in use cannot be deleted. History restores earlier definitions, including entry identities, with the same revision check. Android/TV catalog editing opens through Edit series catalog.

The expected episode catalog records conventional or absolute numbering, titles, and optional air dates without claiming a media file exists. Add them in the catalog editor, or acquire a provider-scoped request: its validated episode list seeds expected coverage during import. The list can contain missing episodes beyond the imported subset. Unknown titles/dates remain absent. Manual definitions and their history use revisions; repeated unchanged import scans retain the existing source fingerprint. Dates are evaluated against server UTC time for the upcoming state. Next-up preserves a missing candidate and reports its scheduled date when known. File availability is determined from actual library/media records.

Counts describe known catalog episodes; a captured request scope is not necessarily the complete series inventory. Provider episode-order fetching, custom source-order interpretation during acquisition, future episode-list refresh, episode segments, independent entity metadata/identifier editing, and installed native catalog/playback qualification remain unfinished.

### Collections and watchlist

Open Collections on web, Windows, Android, or Android TV. Choose a library, name a collection, then find and add videos, tracks, whole series, or music releases. Entries can be reordered or removed; videos play through the existing player, and series/albums open their catalog views. Collections belong to the active profile and retain their order on the server. They keep unavailable entries visible. Collections stay within one library, and protected collections require that library to be unlocked.

The Watchlist view saves videos and series for the active profile. It persists across client restarts and never exposes another profile's entries. Saved entries and library choices clear when protected libraries are hidden. If locking fails, the client keeps its views cleared until Retry hide or Sign out finishes. Movie editions/versions and installed native collection/focus qualification remain unfinished.

The browser suite checks saved series/albums, ordered collection edits, watchlist persistence, actual video playback, and failed-hide recovery. On an isolated HTTPS deployment with the **Compose verification series** fixture already scanned, `node --test tests/deployment/collections.test.mjs` checks server persistence, revision conflicts, paging, idempotent watchlist writes, and deletion. Supply `COMPOSE_TEST_URL`, `COMPOSE_TEST_CA`, `COMPOSE_TEST_USERNAME`, and `COMPOSE_TEST_PASSWORD` through the environment. The application recovery test also verifies collections and watchlists from a baseline recorded before the encrypted snapshot.

### Checks

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked -- --include-ignored
pnpm typecheck
pnpm lint
pnpm format:check
pnpm api:check
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
node --test tests/dependency-security.mjs
python3 -m unittest discover -s tests/deployment -p 'test_*.py'
```

The ignored Rust integration tests use the configured PostgreSQL/Redis services and isolated schemas. Playwright starts compiled binaries, generates synthetic video/music fixtures, and uses a separate temporary schema.

Container checks use `FOXYTAIL_TEST_SERVER_IMAGE`, the configured PostgreSQL/Redis services and the native HTTPS certificate variables. On Windows with a WSL Docker engine, set `FOXYTAIL_TEST_DOCKER_DISTRIBUTION` and `FOXYTAIL_TEST_DOCKER_ADDRESS` to that distribution and its guest IPv4 address; `FOXYTAIL_TEST_DOCKER_CONFIG` optionally selects its Docker CLI configuration directory. Checks create isolated networks, volumes and database schemas and remove their own resources. They do not start or stop Docker. For dedicated Docker test services, set `FOXYTAIL_TEST_DATABASE_CONTAINER` and `FOXYTAIL_TEST_REDIS_CONTAINER` to their container names. The checks temporarily connect those explicitly named services to their network using PostgreSQL port 5432 and Redis port 6379, preserve their default gateway and disconnect them during cleanup. The host-side connection still uses `DB_HOST`/`DB_PORT`; address overrides and container names are mutually exclusive for each service. Use `node tests/containers/request-catalog.mjs` for existing-media request fulfillment and recovery, and `node tests/containers/automatic-acquisition.mjs` for automatic selection, controlled downloader submission and import.

With the isolated HTTPS deployment and media fixtures configured, run `node tests/deployment/run.mjs` to verify all eight deployment workflows. Supply `COMPOSE_TEST_URL`, `COMPOSE_TEST_CA`, `COMPOSE_TEST_USERNAME`, `COMPOSE_TEST_PASSWORD`, and the movie/music/series/video fixture root variables through the environment. Each root is a library root, so its media must sit in the matching section folder: `Movies/TV`, `Music` or `Series/TV`. The runner separates login-heavy phases by the account throttle window; running every file together exhausts that window. Encrypted recovery additionally verifies restored alternate-title search data, its generated indexes and local lyrics.


## Backups

Install `age`, OpenSSL, and Python 3, set `MEDIA_BACKUP_RECIPIENT`, and run `scripts/backup.sh /path/to/backups`. It encrypts a consistent PostgreSQL custom-format dump and a separate archive of configuration and identity secrets. Back up irreplaceable media separately; transcode caches are rebuildable. Keep encrypted copies off-host and test restoration into an isolated database before upgrades. Never restore over the live database as a first experiment.

Each completed backup is published as a directory containing `database.dump.age`, `identity.tar.age`, and `checksums.txt`. Set `MEDIA_BACKUP_IDENTITY` to the age private identity file and run `bash scripts/verify-backup.sh /path/to/snapshot/database.dump.age /path/to/snapshot/identity.tar.age /path/to/snapshot/checksums.txt` from the deployment directory. It checks digests and the bounded identity archive, restores into a randomly named database under a temporary unprivileged role, and validates installation/migration records. It extracts no secrets and removes its temporary database and role.

A migration-21 application recovery drill reused the archived configuration/master key, restored a fresh database, and separately copied the media. HTTPS checks preserved identity, accounts, integration-key decryption, media hashes, custom orders/history, expected coverage, progress, and a resumed episode queue. Use an application image containing the snapshot's migrations: an older image is rejected at startup. Broader recovery, restart/fault, upgrade rollback, and key-rotation qualification remain unfinished.

From that deployment directory, `python3 /path/to/foxytail/tests/deployment/verify_backup_integration.py /path/to/snapshot` tests rejection of changed or truncated dumps, modified manifests, linked identity entries, the wrong decryption key, and dumps requiring superuser access. It uses temporary databases and leaves the running application database intact.

An application rollback does not undo schema migrations. Recovery requires the matching database backup, configuration, and master key. Integration-key changes require re-entering credentials; changing the master key without re-encrypting credentials makes them unreadable.

## Release builds

Tag builds rerun the check workflow, create a draft GitHub Release, and upload signed native installers/APKs and checksums. The protected `release` environment requires `ANDROID_KEYSTORE_BASE64`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `WINDOWS_CERTIFICATE_BASE64`, and `WINDOWS_CERTIFICATE_PASSWORD`, plus an HTTPS `WINDOWS_TIMESTAMP_URL` environment variable. Native release builds fail when signing inputs or signature verification are missing. Keep signing identities stable across upgrades and store their recovery copies separately.

OCI builds include SBOM/provenance attestations and Cosign signing/verification for the exact image digests. Drafts must remain unpublished until the device, security, license, recovery, and performance gates in the design have passed. Workflow source and local builds do not establish that GitHub-hosted signing or publication has succeeded.
