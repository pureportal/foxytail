# Catalog development measurements

The October 14 development probe traversed a 100,000-item synthetic catalog through the production API without duplicate or missing items. Across 240 warmed requests, median latency was 23.66 ms, p95 was 45.33 ms, and maximum latency was 96.97 ms. The 500-page traversal took 19.04 seconds.

These results qualify this corpus and environment. They do not establish the [S0 release benchmark](../BENCHMARKING.md): database hardware and background load were not controlled, the application used Windows with PostgreSQL/Redis on the supplied development services, and no network impairment or cache flush was applied. The source fingerprint covers the catalog endpoint, migration and test; it is not a full repository revision. The synthetic records have small metadata payloads and do not represent every library or language.

The application host was an AMD Ryzen Z2 Go with four physical cores, eight logical processors, Windows 11 Home build 26200, and 32,830,408 KiB visible memory. PostgreSQL reported version 18.6 on Debian x86_64. Cargo used its unoptimized test profile with debug information. The probe sent one HTTP request at a time over loopback to Axum, with database/cache traffic using the development network.

The corpus contains movie/music kinds, repeated creation timestamps, synthetic titles, and Latin/CJK aliases. Eight search scenarios cover recent items, title substrings, reordered words, CJK titles/aliases, case-insensitive alias tokens, an absent title, and a two-character query. Each scenario has one initial request and 30 warmed requests. Initial means the first query after insertion and `ANALYZE`; it is not a cold-cache measurement. Traversal requests use 200 items per page and check all 100,000 unique identities.

[Raw measurements](catalog-development-20261014.json) retain every search trial, aggregate statistics, environment details and the source fingerprint. No user media or credentials are included.

To reproduce with configured PostgreSQL/Redis environment variables:

```powershell
$env:CATALOG_BENCHMARK_OUTPUT = Join-Path $PWD 'catalog-query-probe.json'
cargo test --locked --package media-server --test catalog_search hundred_thousand_item_catalog_query_probe -- --include-ignored --nocapture
```

The test automatically migrates an isolated schema, seeds the corpus, runs the API and removes the schema on completion or assertion failure. Keep raw output private when running additional scenarios against user media.
