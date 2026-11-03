# Sample library

The sample catalog contains 64 real titles: 52 movies and 12 series. Entries have TMDB identities but no local media files, preview clips, or invented episodes. Playback remains unavailable until actual media is added.

Configure and enable TMDB in **Settings → Server**. The server fetches metadata, posters, and available backdrops through that integration. No generated artwork or invented metadata is substituted if TMDB is unavailable.

With the local server and worker running, set `DEMO_USERNAME` and `DEMO_PASSWORD` to an existing administrator's credentials, or supply their Playwright authentication state through `DEMO_STORAGE_STATE`, then run:

```powershell
pnpm demo:seed
```

`DEMO_SERVER` defaults to `http://127.0.0.1:43991`. `DEMO_ROOT` defaults to `data/tmdb-catalog` and must be inside the server's data root. If several TMDB integrations are enabled, select one with `DEMO_TMDB_INTEGRATION`. The command accepts local servers only and uses the sign-in, library, provider-import, and artwork-operation APIs. It does not create accounts or reset credentials.

The libraries appear as **TMDB movies** and **TMDB series**. A local manifest records their IDs and server identity. Repeating the command enriches the same entries without duplicating them. Other libraries are preserved. Media metadata is stored in the database; downloaded artwork uses the server's authenticated artwork cache. The sample library folders contain no media files.

The title references are in `scripts/demo/catalog.json`; the entry point is `scripts/seed-demo.mjs`. The same import is available through **Add title** in Movies and Series.

Live TMDB Playwright coverage is in `tests/e2e/populated-catalog.spec.ts`, enabled explicitly with `TMDB_CATALOG_TEST` and a local administrator's `CATALOG_AUTH_STATE`. Focused dialog checks are in `tests/e2e/catalog-import.spec.ts`; the backend import test runs in a disposable database schema with cached provider responses.
