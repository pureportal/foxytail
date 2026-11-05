# Built-in downloader research and first implementation

Research date: 2026-11-05. This is an experimental first implementation, not a
production replacement for SABnzbd. The existing application and deployment remain
available while the new engine is developed independently.

## What the existing integration does

Foxytail already chooses releases, validates NZBs, records submissions, reconciles
queue/history, checks completed media, and imports files. SABnzbd currently performs
article retrieval and post-processing. The new `foxytail-downloader` binary owns
article retrieval and queue state and exposes a bounded subset of the SAB API.
This permits reuse of the existing integration boundary without running SABnzbd.
Native settings now configure the Usenet server and expose submission-only access.
Jobs submitted directly by another website do not yet create Foxytail requests.

## Protocol findings

- **NZB is a manifest, not the downloaded content.** It describes files and numbered
  Usenet article IDs. File subjects can be obfuscated; final names and byte ranges
  must be checked against the downloaded article headers. Standard NZBs can include
  a public DOCTYPE. The parser must never fetch that declaration or resolve external
  entities. See the [original Newzbin specification mirrored by SABnzbd](https://sabnzbd.org/wiki/extra/nzb-spec).
- **NNTP requires its own transport.** Connections authenticate, request article
  bodies, handle the protocol's terminator and dot escaping, and reconnect on
  failures. Connections should be reused. Production credentials require verified
  TLS, not plaintext authentication. See [RFC 3977](https://www.rfc-editor.org/rfc/rfc3977)
  and [RFC 4643](https://www.rfc-editor.org/rfc/rfc4643).
- **Binary content needs decoding and verification.** The current engine handles
  yEnc byte escaping, single-part CRC32, multipart CRC32, sizes, and byte ranges.
  Missing, overlapping, inconsistent, or corrupt parts must fail before completion.
  PAR2 repair and RAR/7z extraction are separate work. PAR2 can restore missing blocks
  and identify renamed files; its success must be followed by verification.
  See [par2cmdline](https://github.com/Parchive/par2cmdline) and
  [par2cmdline-turbo](https://github.com/animetosho/par2cmdline-turbo).
- **“Send to SABnzbd” is an API contract.** The usual submission modes are multipart
  `addfile` and URL-based `addurl`. Clients expect `status` and `nzo_ids`, plus queue
  and history responses. Full API keys and submission-only NZB keys have different
  authority. A compatibility adapter must report unsupported operations explicitly.
  See the [SABnzbd API reference](https://sabnzbd.org/wiki/configuration/5.1/api).
- **Speed needs measurement.** Disk throughput, TLS, decoding, connection counts,
  and archive processing all influence throughput. Rust alone does not establish
  a performance advantage. Use identical articles, disks, server limits and VPN
  routes when comparing. See [SABnzbd's performance diagnostics](https://sabnzbd.org/wiki/advanced/highspeed-downloading).

## Architecture

The downloader is a separate least-privileged process, with a private persistent
queue and dedicated download directory. It uses concurrent persistent NNTP
connections within each file and a bounded channel feeding one file writer. Each
part is CRC-checked before writing; ranges must cover the file exactly before it
is renamed. Filenames cannot supply paths, Windows device names, or control bytes.
The queue/history file is written through a synced temporary file and atomic rename.
Only one process may use a given data directory.

The first API includes `/api` and `/sabnzbd/api`: version/auth discovery, multipart
submission, query-string and POST-form allowed-host HTTPS URL submission, queue/history, pause/resume,
single-job retry, deletion without deleting files, categories, and completed-folder
discovery. Unsupported modes, XML responses and scripts are rejected. Archive passwords
from API submissions or NZB metadata are encrypted in queue storage. Direct queue/history access requires the full key; submission keys can
only add jobs. URL downloads pin validated public DNS addresses and refuse redirects.

The engine has one configurable TLS Usenet server. It checkpoints verified articles,
retries failed articles three times, reports byte progress, and resumes after restart.
PAR2 repairs missing or corrupt data and restores names from recovery metadata.
RAR, 7z, ZIP and multipart 7z archives are inspected before extraction; paths, links,
duplicates, declared sizes and output sizes are checked. Passwords are supported.
Cached articles are kept beside the payload directory so import scanning excludes them.
Foxytail submissions retain the acquisition folder identity required by import validation.

Compressed NZB ingestion, bandwidth scheduling, multiple news servers, disk reservations,
queue prioritization and benchmarking remain unfinished. No faster-than-SABnzbd claim
is established. This remains experimental until live-provider and VPN testing passes.

## VPN design

The supplied Compose file gives **only the downloader** Gluetun's network namespace.
The downloader has no separate network attachment, cannot manage network interfaces,
and starts after the VPN service is healthy. Gluetun's firewall remains enabled.
Do not add Internet-wide outbound exceptions or attach a second download network.
The web UI and metadata workers remain outside this namespace.

[WireGuard's network namespace design](https://www.wireguard.com/netns/) explains why
process isolation is stronger than merely checking an external IP before a download.
[Gluetun container sharing](https://github.com/qdm12/gluetun-wiki/blob/main/setup/connect-a-container-to-gluetun.md)
provides that boundary. [Firewall options](https://github.com/qdm12/gluetun-wiki/blob/main/setup/options/firewall.md)
govern the permitted ingress and exceptions. Runtime tunnel-drop/leak testing is
still required; the configuration alone is not evidence that traffic is protected.

Templates are included for custom WireGuard and NordVPN WireGuard/OpenVPN. Other supported
Gluetun providers can use the same process boundary without changing the NNTP engine.
NordVPN's WireGuard private key is distinct from an account password. OpenVPN uses
NordVPN service credentials. See [NordVPN provider setup](https://github.com/qdm12/gluetun-wiki/blob/main/setup/providers/nordvpn.md)
and [custom WireGuard setup](https://github.com/qdm12/gluetun-wiki/blob/main/setup/providers/custom.md).

NordVPN OpenVPN can use `deploy/vpn-nordvpn-openvpn.env.example` with Nord's service
credentials. Account login credentials are not accepted. Select `Standard VPN servers`
to exclude dedicated-IP endpoints, and refresh stale server data with
`docker compose -f deploy/compose.downloader-vpn.yaml run --rm --no-deps vpn update -enduser -providers nordvpn`.
The deployment uses Gluetun 3.41.3 and refreshes server data every 480 hours.

## Running the experimental service

1. Copy `deploy/downloader.json.example` to `deploy/downloader/downloader.json`. Supply the
   Usenet server settings and two distinct random keys of at least 32 characters.
   Generate keys locally, for example with `openssl rand -hex 32`. List the exact
   HTTPS indexer hostnames permitted for `addurl`.
2. Copy the desired VPN template to `deploy/vpn.env` and fill its required provider
   credentials. These two runtime files are Git-ignored. Restrict their permissions;
   the JSON file must be readable by container UID 1000. Make `downloads` writable
   by UID 1000 as well.
3. Build/run the isolated deployment with
   `docker compose -f deploy/compose.downloader-vpn.yaml up -d`.
   The API binds to host loopback by default. Configure an intentional LAN binding
   or authenticated HTTPS reverse proxy before testing remote indexer submissions.
4. A SAB-compatible client uses port 43996 and `/api`. Give websites the submission
   key, not the administrative key. Connect the Foxytail downloader in Settings → Downloaders with its full key.
   Its Usenet server and Indexer access dialogs configure credentials and show the
   public submission address and restricted key. Set its local download-path mapping to the same
   host directory mounted into Foxytail; container paths are not interchangeable.

For non-container development, run
`cargo run -p foxytail-downloader -- path/to/downloader.json` with an absolute local
data path. That command does **not** establish a VPN. Use the Compose network
boundary for VPN-protected deployments.

## Verification and remaining work

The protocol tests exercise multipart uploads, separated API authority, pause/resume,
NNTP authentication, multipart assembly and byte equality, queue persistence, hostile
paths/XML and checksums. An opt-in HTTPS test submits SABnzbd's real public test NZB
through `addurl`, paused; this verifies manifest delivery, not its Usenet content.

Run `cargo test -p foxytail-downloader --test protocol -- --include-ignored` to
include that external HTTPS test. The checked-in manifest has provenance and a hash
in `crates/downloader/tests/fixtures/SOURCE.md`.

Before replacing production SABnzbd, finish and verify:

- Multiple news servers, bandwidth limits, disk reservations and queue prioritization.
- Automatic internal registration and library/request association for externally
  submitted jobs.
- More SAB API modes and URL redirect/encoding cases, driven by actual client traces.
- Complete a real provider download and indexer “Send to SABnzbd” action against an
  isolated instance. Match output hashes and imports, not just HTTP success.
- Establish a real VPN, confirm its exit route, interrupt the tunnel during an
  active transfer, and verify no DNS, IPv4 or IPv6 fallback traffic escapes.
- Benchmark against SABnzbd before advertising throughput or usability superiority.

Live verification on 2026-11-05 authenticated Newshosting with verified TLS 1.3
and downloaded through NordVPN OpenVPN using Gluetun 3.41.3. The downloader shared
Gluetun's network namespace and loopback DNS configuration. Pausing the VPN during
an active transfer stopped progress; forced IPv4 and DNS bypass attempts failed,
IPv6 connectivity was unavailable, and the transfer resumed after VPN recovery.
An incomplete PAR2 volume exposed a post-processing bug: incomplete recovery volumes
are now excluded from repair inputs while partial media files remain available for
block recovery. The downloader also implements SABnzbd's top-level retry response.
