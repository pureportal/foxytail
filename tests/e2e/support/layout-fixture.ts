import type { Page } from "@playwright/test";
import type { Identity, Item, Library } from "@foxytail/contracts";

export async function layoutFixture(
  page: Page,
  options: { adult?: boolean; artwork?: boolean } = {},
) {
  const identity: Identity = {
    account_id: "layout-account",
    profile_id: "layout-profile",
    profile_name: "Layout review",
    username: "layout-review",
    session_id: "layout-session",
    permissions_version: "1",
    admin: true,
    adult: options.adult ?? false,
    child: false,
    pin: options.adult ?? false,
    settings_approved: true,
    settings_until: new Date(Date.now() + 3_600_000).toISOString(),
    device_settings: "open",
    shared: false,
    age_limit: null,
    party: [],
    unlock_minutes: 15,
    unlocked: false,
    csrf: "layout-csrf",
    server_time: new Date().toISOString(),
  };
  const libraries: Library[] = [
    {
      id: "films",
      name: "Films",
      kinds: ["movie"],
      folders: [
        {
          id: "films-folder",
          kind: "movie",
          section: "movies/tv",
          root: "/media/films",
          path: "/media/films/Movies/TV",
          available: true,
        },
      ],
      count: 3,
      available: true,
      protected: false,
      balanced: true,
    },
    {
      id: "music",
      name: "Music",
      kinds: ["music"],
      folders: [
        {
          id: "music-folder",
          kind: "music",
          section: "music",
          root: "/media/music",
          path: "/media/music/Music",
          available: true,
        },
      ],
      count: 1,
      available: true,
      protected: false,
      balanced: true,
    },
  ];
  const items: Item[] = [
    {
      id: "one",
      movie_id: "one",
      library_id: "films",
      title: "The Long Journey Home",
      kind: "movie",
      metadata: { year: 2025, genres: ["Adventure"] },
      duration: 7200,
      position: 480,
      protected: false,
    },
    {
      id: "two",
      movie_id: "two",
      library_id: "films",
      title: "Nightfall",
      kind: "movie",
      metadata: { year: 2024 },
      protected: false,
    },
    {
      id: "three",
      library_id: "films",
      title: "A Film with a Longer Title That Wraps Across Several Lines",
      kind: "movie",
      metadata: {},
      available: false,
      protected: false,
    },
    {
      id: "four",
      library_id: "music",
      title: "Quiet Hours",
      kind: "music",
      metadata: { artist: "Test artist" },
      protected: false,
    },
  ];
  const policy = {
    profile_id: identity.profile_id,
    protected: false,
    auto_approve: false,
    daily_limit: null,
    revision: 1,
  };
  const emptyPage = { items: [], next_cursor: null };
  const responses: Record<string, unknown> = {
    "/auth/me": identity,
    "/auth/me/avatar": { data_url: null },
    "/setup": { required: false, password_min_length: 12 },
    "/libraries": libraries,
    "/storage/disks": [
      {
        path: "/data/media/Media1",
        name: "Media1",
        total_bytes: 18 * 1024 ** 4,
        free_bytes: 2 * 1024 ** 4,
      },
    ],
    "/devices": [],
    "/requests/summary": { active: 0, approval: 0, attention: 0 },
    "/discover": { integration_id: "layout-tmdb", items: [], page: 1, total_pages: 1 },
    "/accounts": [],
    "/integrations": [],
    "/auto-requests": [],
    "/downloader": {
      state: "ready",
      host: "news.example.test",
      port: 563,
      tls: true,
      username: "layout",
      has_password: true,
      connections: 20,
      keep_free: 0,
      vpn: "none",
      has_vpn_secret: false,
    },
    "/downloads": { queue: [], history: [], submissions: [] },
    "/server/connection-options": { public_url: "" },
    "/server/artwork-refresh": {
      policy: { interval_days: 30, revision: 1 },
      refreshing: 12,
      due: 2,
      kept: 1,
    },
    "/server/capabilities": {
      server_id: "layout-server",
      api_version: "1",
      delivery: ["original"],
      video_transcoding: false,
      assistant: false,
      speech: false,
    },
    "/music/queue": { items: [], position: 0, repeat_mode: "off", shuffle: false, revision: 0 },
    "/television/queue": null,
    "/music/playlists": emptyPage,
    "/music/artists": emptyPage,
    "/music/releases": emptyPage,
    "/music/facets": { genres: [] },
    "/franchises": [],
    "/music/tracks": emptyPage,
    "/collections": emptyPage,
    "/uploads": [],
    "/collections/choices": emptyPage,
    "/watchlist": emptyPage,
    "/requests": [],
    "/requests/quota": { policy, used: 0, remaining: null, server_time: identity.server_time },
    "/profiles/layout-profile/request-policy": policy,
    "/request-policy-profiles": emptyPage,
    "/server/pairing-policy": { enabled: true, revision: 1, approvers: { mode: "all" } },
    "/metadata/search/providers": [],
    "/metadata/providers": [],
    "/metadata/credits": [],
    "/libraries/films/scan-schedule": {
      interval_seconds: 86400,
      next_scan_at: "2026-05-02T09:00:00Z",
      revision: 1,
    },
    "/movies/review": emptyPage,
    "/server/playback-cache": {
      policy: {
        max_bytes: 8 * 1024 ** 3,
        min_free_bytes: 1024 ** 3,
        retention_seconds: 86400,
        revision: 1,
      },
      used_bytes: 0,
      reserved_bytes: 0,
      free_bytes: 64 * 1024 ** 3,
    },
    "/movies/facets": {
      genres: [],
      tags: [],
      years: [],
      resolutions: [],
      categories: [],
      unavailable: false,
    },
    "/television/series/facets": {
      genres: [],
      tags: [],
      kinds: ["series"],
      resolutions: [],
      categories: [],
      unavailable: false,
    },
    "/television/reviews": emptyPage,
    "/television/series": {
      items: [
        {
          id: "series",
          library_id: "films",
          title: "Northern Lights",
          kind: "series",
          external_ids: {},
          episode_count: 8,
          available_count: 0,
          watched_count: 0,
          protected: false,
          genres: [],
        },
      ],
      next_cursor: null,
    },
    "/movies": {
      items: items
        .filter((item) => item.kind === "movie")
        .map((item) => ({
          id: item.id,
          library_id: item.library_id,
          title: item.title,
          year: item.metadata.year,
          external_ids: {},
          available_count: 0,
          edition_count: 0,
          version_count: 0,
          protected: false,
          watched: false,
          genres: [],
        })),
      next_cursor: null,
    },
  };
  const unhandled: string[] = [];
  const sectionKinds: Record<string, string> = {
    movies: "movie",
    series: "series",
    music: "music",
    books: "book",
  };
  if (options.artwork) {
    items.forEach((item, index) => {
      if (item.available !== false)
        item.artwork = { id: `design-${index}`, kind: "item", fingerprint: "a".repeat(64) };
    });
  }
  let appearance: unknown = null;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname.replace("/api/v1", "");
    if (pathname === "/profile/appearance") {
      if (request.method() === "PUT") {
        appearance = request.postDataJSON().theme;
        await route.fulfill({ status: 204 });
      } else await route.fulfill({ json: { theme: appearance } });
      return;
    }
    if (pathname === "/protected/unlock") {
      if (request.postDataJSON().pin !== "2468") {
        await route.fulfill({ status: 403, json: { error: "invalid_pin" } });
        return;
      }
      identity.unlocked = true;
      identity.unlocked_until = new Date(Date.now() + 600000).toISOString();
      await route.fulfill({ json: {} });
      return;
    }
    if (pathname === "/protected/lock") {
      identity.unlocked = false;
      identity.unlocked_until = null;
      await route.fulfill({ json: {} });
      return;
    }
    if (pathname === "/continue-watching") {
      await route.fulfill({ json: [] });
      return;
    }
    if (pathname === "/books") {
      await route.fulfill({ json: { items: [], next_cursor: null } });
      return;
    }
    if (pathname === "/items") {
      const query = (url.searchParams.get("query") ?? "").toLowerCase();
      const library = url.searchParams.get("library_id");
      const section = url.searchParams.get("section");
      const favorites = url.searchParams.get("favorites") === "true";
      const filtered = items.filter(
        (item) =>
          item.title.toLowerCase().includes(query) &&
          (!library || item.library_id === library) &&
          (!section || item.kind === sectionKinds[section]) &&
          (!favorites || item.favorite),
      );
      await route.fulfill({ json: { items: filtered, next_cursor: null } });
      return;
    }
    const favorite = pathname.match(/^\/items\/([^/]+)\/favorite$/);
    if (favorite && ["PUT", "DELETE"].includes(request.method())) {
      const item = items.find((item) => item.id === favorite[1])!;
      item.favorite = request.method() === "PUT";
      await route.fulfill({ json: {} });
      return;
    }
    const state = pathname.match(/^\/(movies|television\/series)\/([^/]+)\/state$/);
    if (state && request.method() === "PUT") {
      const change = request.postDataJSON() as { favorite?: boolean; watched?: boolean };
      for (const item of items.filter(
        (item) => (state[1] === "movies" ? item.movie_id : item.series_id) === state[2],
      )) {
        if (change.favorite !== undefined) item.favorite = change.favorite;
        if (change.watched !== undefined) item.watched = change.watched;
      }
      await route.fulfill({ status: 204 });
      return;
    }
    const watched = pathname.match(/^\/items\/([^/]+)\/watched$/);
    if (watched && request.method() === "PUT") {
      const item = items.find((item) => item.id === watched[1])!;
      item.watched = request.postDataJSON().watched;
      await route.fulfill({ json: {} });
      return;
    }
    const metadata = pathname.match(/^\/items\/([^/]+)\/metadata(\/history)?$/);
    if (metadata) {
      const item = items.find((item) => item.id === metadata[1])!;
      await route.fulfill({
        json: metadata[2]
          ? []
          : {
              title: item.title,
              metadata: item.metadata,
              external_ids: {},
              provenance: {},
              locked_fields: [],
            },
      });
      return;
    }
    if (Object.hasOwn(responses, pathname)) {
      await route.fulfill({ json: responses[pathname] });
      return;
    }
    unhandled.push(`${request.method()} ${pathname}`);
    await route.fulfill({ status: 501, json: { error: "unhandled_layout_fixture" } });
  });
  return unhandled;
}
