import type { Page } from "@playwright/test";
import type { HomeRowKind, Identity, Item, Library } from "@foxytail/contracts";

export async function layoutFixture(
  page: Page,
  options: { adult?: boolean; artwork?: boolean } = {},
) {
  const identity: Identity = {
    accountId: "layout-account",
    profileId: "layout-profile",
    profileName: "Layout review",
    sessionId: "layout-session",
    permissionsVersion: "1",
    admin: true,
    adult: options.adult ?? false,
    child: false,
    pin: options.adult ?? false,
    settingsApproved: true,
    settingsUntil: new Date(Date.now() + 3_600_000).toISOString(),
    deviceSettings: "open",
    shared: false,
    ageLimit: null,
    party: [],
    unlockMinutes: 15,
    unlocked: false,
    csrf: "layout-csrf",
    serverTime: new Date().toISOString(),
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
          section: "movies_tv",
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
      movieId: "one",
      libraryId: "films",
      title: "The Long Journey Home",
      kind: "movie",
      metadata: { year: 2025, genres: ["Adventure"] },
      duration: 7200,
      position: 480,
      protected: false,
    },
    {
      id: "two",
      movieId: "two",
      libraryId: "films",
      title: "Nightfall",
      kind: "movie",
      metadata: { year: 2024 },
      protected: false,
    },
    {
      id: "three",
      libraryId: "films",
      title: "A Film with a Longer Title That Wraps Across Several Lines",
      kind: "movie",
      metadata: {},
      available: false,
      protected: false,
    },
    {
      id: "four",
      libraryId: "music",
      title: "Quiet Hours",
      kind: "music",
      metadata: { artist: "Test artist" },
      protected: false,
    },
  ];
  const policy = {
    profileId: identity.profileId,
    protected: false,
    autoApprove: false,
    dailyLimit: null,
    revision: 1,
  };
  const emptyPage = { items: [], nextCursor: null };
  const responses: Record<string, unknown> = {
    "/me": identity,
    "/avatars/me": { dataUrl: null },
    "/libraries": { items: libraries, nextCursor: null },
    "/disks": {
      items: [
        {
          path: "/data/media/Media1",
          name: "Media1",
          totalBytes: 18 * 1024 ** 4,
          freeBytes: 2 * 1024 ** 4,
        },
      ],
      nextCursor: null,
    },
    "/devices": emptyPage,
    "/requests/summary": { active: 0, approval: 0, attention: 0 },
    "/featured-titles": { integrationId: "layout-tmdb", items: [], nextCursor: null },
    "/accounts": emptyPage,
    "/integrations": emptyPage,
    "/auto-request-rules": emptyPage,
    "/settings/downloader": {
      state: "ready",
      host: "news.example.test",
      port: 563,
      tls: true,
      hasPassword: true,
      connections: 20,
      keepFree: 0,
      vpn: "none",
      hasVpnSecret: false,
    },
    "/downloads": { queue: [], history: [], submissions: [] },
    "/plans/current": {
      plan: "free",
      entitlements: [],
      subscription: false,
      linked: false,
      accountUrl: "",
      offers: [],
    },
    "/removed-titles": { count: 0 },
    "/sign-in-providers": emptyPage,
    "/settings/playback-languages": Object.fromEntries(
      ["movies", "series", "anime"].map((category) => [
        category,
        {
          audioLanguages: ["en"],
          subtitleLanguages: [],
          subtitleMode: "off",
          hearingImpaired: false,
        },
      ]),
    ),
    "/settings/wanted": {
      revision: 1,
      settings: {
        preferences: { features: [] },
        versions: { default: { wanted: 1080, fallback: 720, fallbackAfterHours: 24 } },
      },
    },
    "/server/connection-options": { public_url: "" },
    "/settings/artwork-refresh": {
      policy: { intervalDays: 30, revision: 1 },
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
    "/music-queues/current": {
      items: [],
      position: 0,
      repeatMode: "off",
      shuffle: false,
      revision: 0,
    },
    "/video-queues/current": null,
    "/playlists": emptyPage,
    "/artists": emptyPage,
    "/albums": emptyPage,
    "/albums/facets": { genres: [] },
    "/franchises": emptyPage,
    "/collections": emptyPage,
    "/uploads": emptyPage,
    "/collections/choices": emptyPage,
    "/watchlist-items": emptyPage,
    "/settings/home": {
      rows: (
        [
          "continue_watching",
          "reading",
          "new_episodes",
          "watchlist",
          "movies",
          "series",
          "music",
          "books",
        ] satisfies HomeRowKind[]
      ).map((kind) => ({ kind, hidden: false })),
    },
    "/new-episode-items": emptyPage,
    "/notifications": emptyPage,
    "/settings/notifications": { ready: true, newEpisode: true, approval: true },
    "/settings/google-push": { projectId: null },
    "/followed-series": emptyPage,
    "/upcoming-episodes": emptyPage,
    "/people": emptyPage,
    "/remote-receivers": emptyPage,
    "/requests": emptyPage,
    "/requests/quota": { policy, used: 0, remaining: null, serverTime: identity.serverTime },
    "/profiles/layout-profile/request-policy": policy,
    "/profiles": emptyPage,
    "/settings/pairing": { enabled: true, revision: 1, approvers: { mode: "all" } },
    "/title-providers": emptyPage,
    "/metadata-providers": emptyPage,
    "/metadata-providers/credits": emptyPage,
    "/libraries/films/scan-schedule": {
      intervalSeconds: 86400,
      nextScanAt: "2026-05-02T09:00:00Z",
      revision: 1,
    },
    "/movies/reviews": emptyPage,
    "/settings/storage-balance": {
      disks: [
        {
          mount: "/data/media/Media1",
          totalBytes: 18 * 1024 ** 4,
          freeBytes: 2 * 1024 ** 4,
          folders: [
            {
              id: "films-folder",
              kind: "movie",
              libraryId: "films",
              libraryName: "Films",
              path: "/media/films/Movies/TV",
              balanced: true,
            },
          ],
        },
      ],
      moves: [],
      settings: {
        enabled: false,
        strategy: "percentage",
        tolerancePercent: 5,
        toleranceGib: 50,
        runLimitGib: null,
        days: [1, 2, 3, 4, 5, 6, 7],
        startMinute: 180,
        durationMinutes: 120,
        timezone: "UTC",
        revision: 1,
      },
    },
    "/storage-balance-runs/plan": { moves: [], count: 0, bytes: 0 },
    "/settings/playback-cache": {
      policy: {
        maxBytes: 8 * 1024 ** 3,
        minFreeBytes: 1024 ** 3,
        retentionSeconds: 86400,
        revision: 1,
      },
      usedBytes: 0,
      reservedBytes: 0,
      freeBytes: 64 * 1024 ** 3,
    },
    "/movies/facets": {
      genres: [],
      tags: [],
      years: [],
      resolutions: [],
      categories: [],
      unavailable: false,
    },
    "/series/facets": {
      genres: [],
      tags: [],
      kinds: ["series"],
      resolutions: [],
      categories: [],
      unavailable: false,
    },
    "/series/reviews": emptyPage,
    "/series": {
      items: [
        {
          id: "series",
          libraryId: "films",
          title: "Northern Lights",
          kind: "series",
          externalIds: {},
          episodeCount: 8,
          availableCount: 0,
          watchedCount: 0,
          protected: false,
          genres: [],
        },
      ],
      nextCursor: null,
    },
    "/movies": {
      items: items
        .filter((item) => item.kind === "movie")
        .map((item) => ({
          id: item.id,
          libraryId: item.libraryId,
          title: item.title,
          year: item.metadata.year,
          externalIds: {},
          availableCount: 0,
          editionCount: 0,
          versionCount: 0,
          protected: false,
          watched: false,
          genres: [],
        })),
      nextCursor: null,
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
    if (pathname === "/settings/appearance") {
      if (request.method() === "PUT") {
        appearance = request.postDataJSON().theme;
        await route.fulfill({ status: 204 });
      } else await route.fulfill({ json: { theme: appearance } });
      return;
    }
    if (pathname === "/protected-libraries/unlock") {
      if (request.postDataJSON().pin !== "2468") {
        await route.fulfill({ status: 403, json: { code: "invalid_pin" } });
        return;
      }
      identity.unlocked = true;
      identity.unlockedUntil = new Date(Date.now() + 600000).toISOString();
      await route.fulfill({ json: {} });
      return;
    }
    if (pathname === "/protected-libraries/lock") {
      identity.unlocked = false;
      identity.unlockedUntil = null;
      await route.fulfill({ json: {} });
      return;
    }
    if (pathname === "/continue-watching-items") {
      await route.fulfill({ json: emptyPage });
      return;
    }
    if (pathname === "/books") {
      await route.fulfill({ json: { items: [], nextCursor: null } });
      return;
    }
    if (pathname === "/items") {
      const query = (url.searchParams.get("query") ?? "").toLowerCase();
      const library = url.searchParams.get("libraryId");
      const section = url.searchParams.get("section");
      const favorites = url.searchParams.get("favorites") === "true";
      const watchlist = url.searchParams.get("watchlist") === "true";
      const filtered = items.filter(
        (item) =>
          item.title.toLowerCase().includes(query) &&
          (!library || item.libraryId === library) &&
          (!section || item.kind === sectionKinds[section]) &&
          (!favorites || item.favorite) &&
          !watchlist,
      );
      await route.fulfill({ json: { items: filtered, nextCursor: null } });
      return;
    }
    const favorite = pathname.match(/^\/items\/([^/]+)\/favorite$/);
    if (favorite && ["PUT", "DELETE"].includes(request.method())) {
      const item = items.find((item) => item.id === favorite[1])!;
      item.favorite = request.method() === "PUT";
      await route.fulfill({ json: {} });
      return;
    }
    const state = pathname.match(/^\/(movies|series)\/([^/]+)\/state$/);
    if (state && request.method() === "PUT") {
      const change = request.postDataJSON() as { favorite?: boolean; watched?: boolean };
      for (const item of items.filter(
        (item) => (state[1] === "movies" ? item.movieId : item.seriesId) === state[2],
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
    const metadata = pathname.match(/^\/items\/([^/]+)\/metadata(-history)?$/);
    if (metadata) {
      const item = items.find((item) => item.id === metadata[1])!;
      await route.fulfill({
        json: metadata[2]
          ? emptyPage
          : {
              title: item.title,
              metadata: item.metadata,
              externalIds: {},
              provenance: {},
              lockedFields: [],
            },
      });
      return;
    }
    if (Object.hasOwn(responses, pathname)) {
      await route.fulfill({ json: responses[pathname] });
      return;
    }
    unhandled.push(`${request.method()} ${pathname}`);
    await route.fulfill({ status: 501, json: { code: "unhandled_layout_fixture" } });
  });
  return unhandled;
}
