import { test, expect, openScreen } from "./fixtures";
import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { seasonPackFixture, type FixtureRelease } from "../fixtures/season-pack";
import { sectionFolder } from "../support/library-sections";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  return { headers: { "X-CSRF-Token": identity.csrf } };
}

async function setup(page: Page, releases: (season: string | null) => FixtureRelease[]) {
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const incoming = path.join(data, `pack-incoming-${randomUUID()}`);
  const libraryRoot = path.join(data, `pack-library-${randomUUID()}`);
  const root = sectionFolder(libraryRoot, "series");
  await mkdir(incoming);
  await mkdir(root, { recursive: true });
  const fixture = await seasonPackFixture(
    incoming,
    path.join(data, "movies", "Synthetic Movie.mp4"),
    releases,
  );
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await db.connect();
  await db.query(`SET search_path TO "${process.env.MEDIA_DB_SCHEMA!}",public`);
  const { headers } = await signIn(page);
  const create = async (route: string, body: unknown) => {
    const response = await page.request.post(`/api/v1/${route}`, { headers, data: body });
    expect(response.status()).toBe(200);
    return response.json();
  };
  const title = `Pack Show ${randomUUID().slice(0, 8)}`;
  const indexer = (
    await create("integrations", {
      kind: "newznab",
      name: `${title} indexer`,
      base_url: fixture.indexer,
      secret: fixture.secret,
    })
  ).id;
  const downloader = (
    await create("integrations", {
      kind: "sabnzbd",
      name: `${title} downloader`,
      base_url: fixture.downloader,
      secret: fixture.secret,
      options: { download_path: { remote_root: "/downloads", local_root: incoming } },
    })
  ).id;
  const library = (
    await create("libraries", {
      name: title,
      roots: [{ folder: libraryRoot }],
    })
  ).id;
  const request = async (scope: { type: string }): Promise<string> =>
    (
      await create("requests", {
        kind: "series",
        title,
        scope,
        ...(scope.type === "season" ? { episode_numbers: [1] } : {}),
      })
    ).id;
  const prepare = async (id: string, episodes: [number, number, string | null][]) => {
    await db.query("DELETE FROM request_episodes WHERE request_id=$1", [id]);
    for (const [season, episode, name] of episodes)
      await db.query(
        "INSERT INTO request_episodes(request_id,season,episode,title) VALUES($1,$2,$3,$4)",
        [id, season, episode, name],
      );
    await db.query("UPDATE requests SET source_metadata=$2 WHERE id=$1", [
      id,
      {
        provider: "tmdb",
        reference: { entity: "tv", id: String(Date.now()), locale: "en-US" },
        fields: { title, year: 2020 },
        external_ids: { "imdb:tv": { entity: "tv", id: fixture.identity.imdb } },
        fetched_at: new Date().toISOString(),
        attribution: "TMDB fixture",
      },
    ]);
  };
  const monitor = async (id: string) => {
    const saved = await page.request.put(`/api/v1/requests/${id}/search-monitor`, {
      headers,
      data: {
        generation: null,
        enabled: true,
        interval_seconds: 300,
        automatic: { downloader_id: downloader, library_id: library, category: "" },
      },
    });
    expect(saved.status()).toBe(200);
  };
  return {
    db,
    fixture,
    title,
    root,
    headers,
    library,
    request,
    prepare,
    monitor,
    detail: async (id: string) =>
      (await (await page.request.get(`/api/v1/requests/${id}`)).json()) as {
        request: { status: string; reason: string | null };
        episodes: { season: number; episode: number; available: boolean }[];
      },
    available: async (id: string, timeout: number) => {
      await expect
        .poll(
          async () => {
            const { request, episodes } = await (
              await page.request.get(`/api/v1/requests/${id}`)
            ).json();
            if (request.status === "needs_attention")
              throw new Error(
                `Needs attention: ${request.reason}; ${JSON.stringify(episodes)}; ${JSON.stringify(request.download)}`,
              );
            return request.status;
          },
          { timeout },
        )
        .toBe("available");
    },
    close: async () => {
      for (const id of [indexer, downloader])
        await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [id]);
      await db.end();
      await fixture.close();
    },
  };
}

async function listFiles(directory: string, prefix = ""): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory())
      found.push(...(await listFiles(path.join(directory, entry.name), name)));
    else found.push(name);
  }
  return found.sort();
}

test("a messy season pack imports what it can and a later release fills the gap", async ({
  page,
}, testInfo) => {
  test.setTimeout(240000);
  const pack: FixtureRelease = {
    guid: "pack",
    title: "Pack.Show.S01.COMPLETE.1080p.BluRay.x265-TEAM",
    files: [
      "Pack.Show.S01E01.1080p.BluRay.x265-TEAM.mp4",
      "Season 1/02 - Bare Number.mp4",
      "Pack.Show.S01E03E04.1080p.BluRay.x265-TEAM.mp4",
      "Pack.Show.S01E05.1080p.BluRay.x265-TEAM.mp4",
      "Pack.Show.S01E05.PROPER.mp4",
      "Pack.Show.S02E01.mp4",
      "Featurette.mp4",
      "Sample/sample.mp4",
    ],
    sidecars: {
      "Pack.Show.S01E05.1080p.BluRay.x265-TEAM.nfo": "  ___\n /_ _\\ Scene notes\n",
      "Pack.Show.S01E01.1080p.BluRay.x265-TEAM.en.srt": "1\n00:00:00,000 --> 00:00:01,000\nHello\n",
    },
  };
  const single: FixtureRelease = {
    guid: "single",
    title: "Pack.Show.S01E06.1080p.WEB-DL.H.264-TEAM",
    files: ["Pack.Show.S01E06.1080p.WEB-DL.H.264-TEAM.mp4"],
  };
  const context = await setup(page, () => [single, pack]);
  try {
    const request = await context.request({ type: "season", season: 1 } as { type: string });
    await context.prepare(request, [
      [1, 1, "One"],
      [1, 2, "Two"],
      [1, 3, "Three"],
      [1, 4, "Four"],
      [1, 5, "Five"],
      [1, 6, "Six"],
    ]);
    await context.monitor(request);
    await expect
      .poll(
        async () => {
          const { request: current, episodes } = await context.detail(request);
          if (current.status === "needs_attention")
            throw new Error(`Needs attention: ${current.reason}`);
          return episodes.filter((episode) => episode.available).length;
        },
        { timeout: 180000 },
      )
      .toBe(5);
    expect(context.fixture.grabbed[0]).toBe("pack");
    await openScreen(page, "Requests");
    const row = page.locator(`li[data-request-id="${request}"]`);
    await expect(row.getByText("5 of 6 episodes")).toBeVisible();
    await row.getByText("3 files skipped", { exact: true }).click();
    await expect(row.getByText("Not part of this request")).toBeVisible();
    await expect(row.getByText("Episode number not recognised")).toBeVisible();
    await expect(row.getByText("Another copy was kept")).toBeVisible();
    await row.getByRole("button", { name: "View episodes", exact: true }).click();
    const episodes = row.getByRole("region", { name: "Requested episodes", exact: true });
    await expect(episodes.getByText("5 of 6", { exact: true })).toBeVisible();
    await expect(episodes.getByText("Four", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("pack-partial.png"), fullPage: true });
    await context.available(request, 150000);
    expect(context.fixture.grabbed).toEqual(["pack", "single"]);
    expect(context.fixture.errors).toEqual([]);
    const files = await listFiles(context.root);
    const folders = new Set(files.map((file) => file.split("/")[0]));
    expect([...folders]).toHaveLength(1);
    expect([...folders][0]).toContain(`${context.title} (2020) [tmdbid=`);
    expect([...folders][0]).toContain(`[imdbid=${context.fixture.identity.imdb}]`);
    const prefix = `${context.title} (2020) - `;
    expect(files.map((file) => file.split("/")[1])).toEqual(
      [
        `${prefix}S01E01 - One [Bluray-320x180][AAC 1.0][x264]-TEAM.en.srt`,
        `${prefix}S01E01 - One [Bluray-320x180][AAC 1.0][x264]-TEAM.mp4`,
        `${prefix}S01E02 - Two [Bluray-320x180][AAC 1.0][x264]-TEAM.mp4`,
        `${prefix}S01E03-E04 - Three + Four [Bluray-320x180][AAC 1.0][x264]-TEAM.mp4`,
        `${prefix}S01E05 - Five [Bluray-320x180][AAC 1.0][x264]-TEAM.mp4`,
        `${prefix}S01E06 - Six [WEBDL-320x180][AAC 1.0][h264]-TEAM.mp4`,
      ].sort(),
    );
  } finally {
    await context.close();
  }
});

test("a whole-series request walks missing seasons and honours a custom folder scheme", async ({
  page,
}) => {
  test.setTimeout(240000);
  const seasonPack = (season: number): FixtureRelease => ({
    guid: `season-${season}`,
    title: `Pack.Show.S0${season}.1080p.WEB-DL.H.265-TEAM`,
    files: [
      `Pack.Show.S0${season}E01.1080p.WEB-DL.H.265-TEAM.mp4`,
      `Pack.Show.S0${season}E02.1080p.WEB-DL.H.265-TEAM.mp4`,
    ],
  });
  const context = await setup(page, (season) =>
    season === null ? [] : [seasonPack(Number(season))],
  );
  const custom = {
    folder: "{title}",
    file: "Season {season:00}/{title} S{season:00}E{episode:00}< {quality}>",
  };
  try {
    expect(
      (
        await page.request.put("/api/v1/naming/series", { headers: context.headers, data: custom })
      ).status(),
    ).toBe(204);
    const request = await context.request({ type: "title" });
    await context.prepare(request, [
      [1, 1, null],
      [1, 2, null],
      [2, 1, null],
      [2, 2, null],
    ]);
    await context.monitor(request);
    await context.available(request, 150000);
    expect(context.fixture.grabbed).toEqual(["season-1", "season-2"]);
    expect(context.fixture.searches.slice(0, 2)).toEqual([null, "1"]);
    expect(context.fixture.searches).toContain("2");
    const files = await listFiles(context.root);
    const name = context.title;
    expect(files).toEqual(
      [1, 2].flatMap((season) =>
        [1, 2].map(
          (episode) =>
            `${name}/Season 0${season}/${name} S0${season}E0${episode} WEBDL-320x180.mp4`,
        ),
      ),
    );
    await stat(path.join(context.root, name, "Season 01"));
  } finally {
    await page.request.put("/api/v1/naming/series", {
      headers: context.headers,
      data: {
        folder: "{title}< ({year})>< [tmdbid={tmdb}]>< [imdbid={imdb}]>",
        file: "{title}< ({year})> - {episodes}< - {episode_title}>< <[{service}]><[{quality}]><[{audio}< {channels}>]><[{hdr}]><[{codec}]>><-{group}>",
      },
    });
    await context.close();
  }
});
