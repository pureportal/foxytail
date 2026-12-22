import { test, expect, openScreen, enterCredentials } from "./fixtures";
import type { Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { seasonPackFixture, type FixtureRelease } from "../fixtures/season-pack";

async function signIn(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/me")).json();
  return { headers: { "X-CSRF-Token": identity.csrf } };
}

function showName() {
  const suffix = randomUUID()
    .replace(/[^a-f]/g, "")
    .slice(0, 8);
  const title = `Pack Show ${suffix}`;
  return { title, release: title.replaceAll(" ", ".") };
}

async function setup(
  page: Page,
  title: string,
  releases: (season: string | null) => FixtureRelease[],
) {
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const libraryRoot = path.join(data, `pack-library-${randomUUID()}`);
  await mkdir(libraryRoot);
  const fixture = await seasonPackFixture(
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
    expect(response.status()).toBe(201);
    return response.json();
  };
  const configured = await page.request.put("/api/v1/settings/downloader", {
    headers,
    data: fixture.downloader,
  });
  expect(configured.status()).toBe(200);
  let indexer: string | undefined;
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
        ...(scope.type === "season" ? { episodeNumbers: [1] } : {}),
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
    indexer ??= (
      await create("integrations", {
        kind: "newznab",
        name: `${title} indexer`,
        baseUrl: fixture.indexer,
        secret: fixture.secret,
      })
    ).id;
    const saved = await page.request.put(`/api/v1/requests/${id}/search-monitor`, {
      headers,
      data: {
        generation: null,
        enabled: true,
        intervalSeconds: 300,
        automatic: true,
      },
    });
    expect(saved.status()).toBe(200);
  };
  return {
    db,
    fixture,
    title,
    headers,
    library,
    request,
    prepare,
    monitor,
    imported: async () => {
      const { rows } = await db.query(
        "SELECT path FROM media_files WHERE available AND strpos(path, $1) > 0 LIMIT 1",
        [title],
      );
      const file: string = rows[0].path;
      const root = file.slice(0, file.indexOf(title) - 1);
      return { root, files: (await listFiles(root)).filter((name) => name.startsWith(title)) };
    },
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
      if (indexer) await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [indexer]);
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
  const show = showName();
  const pack: FixtureRelease = {
    guid: "pack",
    title: `${show.release}.S01.COMPLETE.1080p.BluRay.x265-TEAM`,
    files: [
      "Pack.Show.S01E01.1080p.BluRay.x265-TEAM.mp4",
      "02 - Bare Number.mp4",
      "Pack.Show.S01E03E04.1080p.BluRay.x265-TEAM.mp4",
      "Pack.Show.S01E05.1080p.BluRay.x265-TEAM.mp4",
      "Pack.Show.S01E05.PROPER.mp4",
      "Pack.Show.S02E01.mp4",
      "Featurette.mp4",
      "sample.mp4",
    ],
    sidecars: {
      "Pack.Show.S01E05.1080p.BluRay.x265-TEAM.nfo": "  ___\n /_ _\\ Scene notes\n",
      "Pack.Show.S01E01.1080p.BluRay.x265-TEAM.en.srt": "1\n00:00:00,000 --> 00:00:01,000\nHello\n",
    },
  };
  const single: FixtureRelease = {
    guid: "single",
    title: `${show.release}.S01E06.1080p.WEB-DL.H.264-TEAM`,
    files: ["Pack.Show.S01E06.1080p.WEB-DL.H.264-TEAM.mp4"],
  };
  const context = await setup(page, show.title, () => [single, pack]);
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
    await row.getByRole("button", { name: "Episodes", exact: true }).click();
    const episodes = row.getByRole("region", { name: "Requested episodes", exact: true });
    await expect(episodes.getByText("5 of 6", { exact: true })).toBeVisible();
    await expect(episodes.getByText("Four", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("pack-partial.png"), fullPage: true });
    await context.available(request, 150000);
    expect(context.fixture.grabbed).toEqual(["pack", "single"]);
    expect(context.fixture.errors).toEqual([]);
    const { files } = await context.imported();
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
  const show = showName();
  const seasonPack = (season: number): FixtureRelease => ({
    guid: `season-${season}`,
    title: `${show.release}.S0${season}.1080p.WEB-DL.H.265-TEAM`,
    files: [
      `Pack.Show.S0${season}E01.1080p.WEB-DL.H.265-TEAM.mp4`,
      `Pack.Show.S0${season}E02.1080p.WEB-DL.H.265-TEAM.mp4`,
    ],
  });
  const context = await setup(page, show.title, (season) =>
    season === null ? [] : [seasonPack(Number(season))],
  );
  const custom = {
    folder: "{title}",
    file: "Season {season:00}/{title} S{season:00}E{episode:00}< {quality}>",
  };
  try {
    expect(
      (
        await page.request.patch("/api/v1/naming-schemes/series", {
          headers: context.headers,
          data: custom,
        })
      ).status(),
    ).toBe(200);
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
    const { root, files } = await context.imported();
    const name = context.title;
    expect(files).toEqual(
      [1, 2].flatMap((season) =>
        [1, 2].map(
          (episode) =>
            `${name}/Season 0${season}/${name} S0${season}E0${episode} WEBDL-320x180.mp4`,
        ),
      ),
    );
    await stat(path.join(root, name, "Season 01"));
  } finally {
    await page.request.patch("/api/v1/naming-schemes/series", {
      headers: context.headers,
      data: {
        folder: "{title}< ({year})>< [tmdbid={tmdb}]>< [imdbid={imdb}]>",
        file: "{title}< ({year})> - {episodes}< - {episode_title}>< <[{service}]><[{quality}]><[{audio}< {channels}>]><[{hdr}]><[{codec}]>><-{group}>",
      },
    });
    await context.close();
  }
});
