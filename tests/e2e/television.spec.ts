import {
  openPlayerTracks,
  respondToConfirmation,
  audioChoices,
  enterCredentials,
} from "./fixtures";
import { test, expect, type Page } from "./fixtures";
import type { Locator } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { cp } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { sectionFolder } from "../support/library-sections";

function episodeRow(page: Page, catalog: Locator, number: number) {
  return catalog.locator("ol > li").filter({
    has: page.getByRole("button", { name: new RegExp(`Season 1, episode ${number}\\b`) }),
  });
}

async function seriesRoot(schema: string) {
  const root = path.resolve("data", schema, `television-${randomUUID()}`);
  await cp(path.resolve("data", schema, "series"), sectionFolder(root, "series"), {
    recursive: true,
  });
  return root;
}

async function scanFinished(page: Page, library: string) {
  await expect
    .poll(
      async () => {
        const libraries = (await (await page.request.get("/api/v1/libraries?limit=100")).json())
          .items;
        return (
          libraries.find((entry: { id: string; scannedAt?: string | null }) => entry.id === library)
            ?.scannedAt ?? null
        );
      },
      { timeout: 30000 },
    )
    .not.toBeNull();
}

async function removeLibrary(library: string, schema: string) {
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await db.connect();
  try {
    const series = (
      await db.query(`SELECT identity_key FROM "${schema}".tv_series WHERE library_id=$1`, [
        library,
      ])
    ).rows.map((row: { identity_key: string }) => row.identity_key);
    await db.query(`DELETE FROM "${schema}".jobs WHERE payload->>'library_id'=$1`, [library]);
    await db.query(
      `DELETE FROM "${schema}".playback_sessions WHERE file_id IN (SELECT f.id FROM "${schema}".media_files f JOIN "${schema}".items i ON i.id=f.item_id WHERE i.library_id=$1)`,
      [library],
    );
    await db.query(`DELETE FROM "${schema}".libraries WHERE id=$1`, [library]);
    await db.query(
      `DELETE FROM "${schema}".title_states t USING unnest($1::text[]) k WHERE starts_with(t.title_key, 'episode:' || k || ':') OR t.title_key='series:' || k`,
      [series],
    );
  } finally {
    await db.end();
  }
}

test("TV queue saves its cursor, attaches replacement tracks, advances combined files and stops at gaps", async ({
  page,
}) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/me")).json();
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Queue Series", roots: [{ folder: await seriesRoot(schema) }] },
  });
  expect(created.status()).toBe(201);
  const library = await created.json();
  try {
    let series: string;
    await expect
      .poll(
        async () => {
          const value = await (
            await page.request.get(`/api/v1/series?libraryId=${library.id}`)
          ).json();
          series = value.items[0]?.id;
          return value.items[0]?.availableCount;
        },
        { timeout: 30000 },
      )
      .toBe(4);
    const expected = await page.request.put(`/api/v1/series/${series!}/expected`, {
      headers: { "X-CSRF-Token": identity.csrf },
      data: {
        revision: 0,
        episodes: [{ season: 1, number: 4, title: "Missing fourth", airDate: "2100-01-01" }],
      },
    });
    expect(expected.status()).toBe(200);
    await page.getByRole("button", { name: "Series", exact: true }).click();
    const catalog = page.getByRole("region", { name: "Series library" });
    await catalog.getByRole("button", { name: "Synthetic Series", exact: true }).click();
    await catalog.getByRole("button", { name: "Play next", exact: true }).click();
    const player = page.getByRole("main", { name: "Video player" });
    const combined = player.getByRole("heading", { name: "Combined" });
    const audioOptions = audioChoices(player).getByRole("radio");
    const audio = audioOptions.first();
    await expect(combined).toBeVisible();
    await openPlayerTracks(player);
    await expect(audio).toBeEnabled();
    const queue = async () => (await page.request.get("/api/v1/video-queues/current")).json();
    const attached = await queue();
    const replacement = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/playback-sessions" &&
        response.request().method() === "POST",
    );
    await audioOptions.nth(1).click();
    const replaced = await (await replacement).json();
    await expect.poll(async () => (await queue()).revision).toBeGreaterThan(attached.revision);
    await expect
      .poll(
        async () =>
          (await (await page.request.get(replaced.mediaUrl)).text()).includes("#EXT-X-ENDLIST"),
        { timeout: 20000 },
      )
      .toBe(true);
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.duration), {
        timeout: 20000,
      })
      .toBeGreaterThanOrEqual(replaced.plan.duration - 0.25);
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime), {
        timeout: 20000,
      })
      .toBeGreaterThan(0);
    const progress = /\/api\/v1\/playback-sessions\/[^/]+\/progress$/;
    await page.route(progress, (route) =>
      route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ code: "conflict", reason: "stale_revision" }),
      }),
    );
    await page.locator("video").evaluate((video: HTMLVideoElement) => {
      video.currentTime = video.duration - 0.15;
    });
    await expect(page.getByRole("alert")).toBeVisible();
    expect((await queue()).current.number).toBe(1);
    await page.unroute(progress);
    await page.locator("video").evaluate((video: HTMLVideoElement) => {
      video.currentTime = 1;
    });
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await catalog.getByRole("button", { name: "Resume queue", exact: true }).click();
    await expect(combined).toBeVisible();
    await openPlayerTracks(player);
    await expect(audio).toBeEnabled();
    await page.locator("video").evaluate((video: HTMLVideoElement) => {
      video.currentTime = video.duration - 0.15;
    });
    const third = player.getByRole("heading", { name: "Third" });
    await expect(third).toBeVisible();
    expect((await queue()).position).toBe(2);
    const episodes = await (
      await page.request.get(`/api/v1/series/${series!}/episodes?order=aired`)
    ).json();
    expect(episodes.items.filter((episode: { watched: boolean }) => episode.watched)).toHaveLength(
      2,
    );
    await openPlayerTracks(player);
    await expect(audio).toBeEnabled();
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await page.reload();
    await page.getByRole("button", { name: "Series", exact: true }).click();
    await catalog.getByRole("button", { name: "Synthetic Series", exact: true }).click();
    await catalog.getByRole("button", { name: "Resume queue", exact: true }).click();
    await expect(third).toBeVisible();
    await openPlayerTracks(player);
    await expect(audio).toBeEnabled();
    await expect
      .poll(() => player.locator("video").evaluate((video: HTMLVideoElement) => video.duration), {
        timeout: 20000,
      })
      .toBeGreaterThan(1);
    await expect
      .poll(
        () => player.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime),
        {
          timeout: 20000,
        },
      )
      .toBeGreaterThan(0);
    await page.locator("video").evaluate((video: HTMLVideoElement) => {
      video.currentTime = video.duration - 0.15;
    });
    await expect(third).toHaveCount(0);
    await expect(catalog.getByText("Episode 4 is unavailable.", { exact: true })).toBeVisible();
    await expect(
      catalog
        .locator("ol > li")
        .filter({ has: page.getByRole("button", { name: "Mark unwatched", exact: true }) }),
    ).toHaveCount(3);
    expect((await queue()).status).toBe("blocked");
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await removeLibrary(library.id, schema);
  }
});

test("shuffle plays every available episode once, watched ones included", async ({ page }) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/me")).json();
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Shuffle Series", roots: [{ folder: await seriesRoot(schema) }] },
  });
  expect(created.status()).toBe(201);
  const library = await created.json();
  try {
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`/api/v1/series?libraryId=${library.id}`)).json()).items[0]
            ?.availableCount,
        { timeout: 30000 },
      )
      .toBe(4);
    await scanFinished(page, library.id);
    await page.getByRole("button", { name: "Series", exact: true }).click();
    const catalog = page.getByRole("region", { name: "Series library" });
    await catalog.getByRole("button", { name: "Synthetic Series", exact: true }).click();
    await episodeRow(page, catalog, 3)
      .getByRole("button", { name: "Mark watched", exact: true })
      .click();
    await expect(
      episodeRow(page, catalog, 3).getByRole("button", { name: "Mark unwatched", exact: true }),
    ).toBeVisible();
    await catalog.getByRole("button", { name: "Shuffle", exact: true }).click();
    const player = page.getByRole("main", { name: "Video player" });
    const playing = player.getByRole("heading", { name: /^(Combined|Third)$/ });
    const queue = async () => (await page.request.get("/api/v1/video-queues/current")).json();
    await expect(playing).toBeVisible();
    await expect.poll(async () => (await queue()).status).toBe("playing");
    expect((await queue()).total).toBe(2);
    const first = await playing.innerText();
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime), {
        timeout: 20000,
      })
      .toBeGreaterThan(0);
    await player.getByRole("button", { name: "Next episode", exact: true }).click();
    await expect(
      player.getByRole("heading", { name: first === "Third" ? "Combined" : "Third", exact: true }),
    ).toBeVisible();
    expect((await queue()).next).toBeNull();
    await openPlayerTracks(player);
    await expect(audioChoices(player).getByRole("radio").first()).toBeEnabled();
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await removeLibrary(library.id, schema);
  }
});

test("series seasons combined episodes next-up matching and actual playback", async ({ page }) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/me")).json();
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "E2E Series", roots: [{ folder: await seriesRoot(schema) }] },
  });
  expect(created.status()).toBe(201);
  const library = await created.json();
  try {
    await expect
      .poll(
        async () => {
          const response = await page.request.get(`/api/v1/series?libraryId=${library.id}`);
          const body = await response.json();
          return body.items[0]?.availableCount;
        },
        { timeout: 30000 },
      )
      .toBe(4);
    await scanFinished(page, library.id);
    await page.getByRole("button", { name: "Series", exact: true }).click();
    const catalog = page.getByRole("region", { name: "Series library" });
    await catalog.getByRole("button", { name: "Synthetic Series", exact: true }).click();
    await expect(catalog.getByRole("heading", { name: "Synthetic Series" })).toBeVisible();
    const seasons = catalog.getByRole("group", { name: "Season", exact: true });
    await seasons.getByRole("button", { name: "Season 1", exact: true }).click();
    await expect(catalog.locator("ol > li")).toHaveCount(3);
    const first = episodeRow(page, catalog, 1);
    await first.getByRole("button", { name: "Mark watched", exact: true }).click();
    await expect(
      catalog
        .locator("ol > li")
        .filter({ has: page.getByRole("button", { name: "Mark unwatched", exact: true }) }),
    ).toHaveCount(2);
    await catalog.getByRole("button", { name: "Play next", exact: true }).click();
    const player = page.getByRole("main", { name: "Video player" });
    await expect(player.getByRole("heading", { name: "Third", exact: true })).toBeVisible();
    await expect
      .poll(
        () => page.locator("video").evaluate((element: HTMLVideoElement) => element.currentTime),
        { timeout: 20000 },
      )
      .toBeGreaterThan(0);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await catalog.getByRole("combobox", { name: "Order", exact: true }).selectOption("aired");
    await seasons.getByRole("button", { name: "Specials", exact: true }).click();
    await expect(catalog.locator("ol > li")).toHaveCount(1);
    await catalog.getByRole("combobox", { name: "Order", exact: true }).selectOption("absolute");
    await expect(catalog.locator("ol > li")).toHaveCount(4);
    await catalog.getByRole("button", { name: "Back to series", exact: true }).click();
    await catalog.getByRole("button", { name: "Manage", exact: true }).click();
    await page.getByRole("menuitem", { name: "Unmatched files", exact: true }).click();
    const reviews = page.getByRole("dialog", { name: "Unmatched files", exact: true });
    await reviews.getByRole("button", { name: "Match", exact: true }).click();
    const match = catalog.getByRole("form", { name: "Match file" });
    const list = await (await page.request.get(`/api/v1/series?libraryId=${library.id}`)).json();
    await match.getByLabel("Series", { exact: true }).selectOption(list.items[0].id);
    await match.getByLabel("Season", { exact: true }).fill("1");
    await match.getByLabel("Episodes", { exact: true }).fill("6,7");
    await match.getByLabel("Absolute episodes", { exact: true }).fill("6,7");
    await match.getByRole("button", { name: "Save match", exact: true }).click();
    await expect(match).toHaveCount(0);
    await reviews.getByRole("button", { name: "Close", exact: true }).click();
    await expect(reviews).toHaveCount(0);
    await catalog.getByRole("button", { name: "Synthetic Series", exact: true }).click();
    await expect(catalog.getByRole("combobox", { name: "Order", exact: true })).toHaveValue(
      "absolute",
    );
    await catalog.getByRole("combobox", { name: "Order", exact: true }).selectOption("aired");
    await seasons.getByRole("button", { name: "Season 1", exact: true }).click();
    await expect(catalog.locator("ol > li")).toHaveCount(5);
    await expect(episodeRow(page, catalog, 7)).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await removeLibrary(library.id, schema);
  }
});

test("custom orders persist per profile and expected gaps retain dates and reversible history", async ({
  page,
}) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/me")).json();
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "E2E Orders", roots: [{ folder: await seriesRoot(schema) }] },
  });
  expect(created.status()).toBe(201);
  const library = await created.json();
  try {
    await scanFinished(page, library.id);
    await page.getByRole("button", { name: "Series", exact: true }).click();
    const catalog = page.getByRole("region", { name: "Series library" });
    await catalog.getByRole("button", { name: "Synthetic Series", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit Synthetic Series", exact: true });
    const openEditor = async () => {
      await catalog.getByRole("button", { name: "Edit", exact: true }).click();
      await editor.getByRole("button", { name: "Episodes and ordering", exact: true }).click();
    };
    const closeEditor = async () => {
      if (await editor.count())
        await editor.getByRole("button", { name: "Close", exact: true }).click();
      await expect(editor).toHaveCount(0);
    };
    await openEditor();
    await editor.getByRole("button", { name: "Create episode order", exact: true }).click();
    const order = editor.getByRole("form", { name: "Episode order", exact: true });
    await order.getByLabel("Order name", { exact: true }).fill("Story order");
    await order.getByLabel("Season", { exact: true }).fill("2");
    await order.getByLabel("Episode", { exact: true }).fill("1");
    await expect(order.getByRole("checkbox", { name: "S1 E3", exact: true })).toBeVisible();
    await order.getByRole("checkbox", { name: "S1 E3", exact: true }).check();
    await order.getByRole("button", { name: "Add episode", exact: true }).click();
    await order.getByLabel("Season", { exact: true }).fill("2");
    await order.getByLabel("Episode", { exact: true }).fill("2");
    await order.getByRole("checkbox", { name: "S1 E1", exact: true }).check();
    await order.getByRole("checkbox", { name: "S1 E2", exact: true }).check();
    await order.getByRole("button", { name: "Add episode", exact: true }).click();
    await order.getByRole("button", { name: "Save order", exact: true }).click();
    await expect(order).toHaveCount(0);
    await closeEditor();
    await catalog
      .getByRole("combobox", { name: "Order", exact: true })
      .selectOption({ label: "Story order" });
    const chosenOrder = await catalog
      .getByRole("combobox", { name: "Order", exact: true })
      .inputValue();
    await expect(catalog.locator("ol > li").first()).toContainText("Third");
    await catalog.getByRole("button", { name: "Play next", exact: true }).click();
    const player = page.getByRole("main", { name: "Video player" });
    await expect(player).toBeVisible();
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime), {
        timeout: 20000,
      })
      .toBeGreaterThan(0);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await catalog.getByRole("button", { name: "Back to series", exact: true }).click();
    await catalog.getByRole("button", { name: "Synthetic Series", exact: true }).click();
    await expect(catalog.getByRole("combobox", { name: "Order", exact: true })).toHaveValue(
      chosenOrder,
    );
    await openEditor();
    await editor.getByRole("button", { name: "Edit Story order", exact: true }).click();
    await order
      .locator("ol > li")
      .nth(1)
      .getByRole("button", { name: "Move up", exact: true })
      .click();
    await order.getByRole("button", { name: "Save order", exact: true }).click();
    await expect(order).toHaveCount(0);
    await closeEditor();
    await expect(catalog.locator("ol > li").first()).toContainText("Episode 2");
    await openEditor();
    await editor.getByRole("button", { name: "Edit Story order", exact: true }).click();
    await order.getByRole("button", { name: "History", exact: true }).click();
    await order
      .getByRole("button", { name: /^Restore / })
      .first()
      .click();
    await respondToConfirmation(page, true);
    await expect(order).toHaveCount(0);
    await closeEditor();
    await expect(catalog.locator("ol > li").first()).toContainText("Third");
    await catalog.getByRole("combobox", { name: "Order", exact: true }).selectOption("aired");
    const third = episodeRow(page, catalog, 3);
    await third.getByRole("button", { name: "Mark watched", exact: true }).click();
    const first = episodeRow(page, catalog, 1);
    await first.getByRole("button", { name: "Mark watched", exact: true }).click();
    await openEditor();
    await editor.getByRole("button", { name: "Expected episodes", exact: true }).click();
    const expected = editor.getByRole("form", { name: "Expected episodes", exact: true });
    await expected.getByLabel("Season", { exact: true }).fill("1");
    await expected.getByLabel("Episode", { exact: true }).fill("4");
    await expected.getByLabel("Episode title", { exact: true }).fill("Upcoming fourth");
    await expected.getByLabel("Air date", { exact: true }).fill("2100-01-01");
    await expected.getByRole("button", { name: "Add episode", exact: true }).click();
    await expected.getByRole("button", { name: "Save expected episodes", exact: true }).click();
    await expect(expected).toHaveCount(0);
    await closeEditor();
    const fourth = episodeRow(page, catalog, 4);
    await expect(fourth).toContainText("Upcoming fourth");
    await expect(fourth).toContainText("2100-01-01");
    await expect(fourth).toContainText("Unavailable");
    await catalog.getByRole("button", { name: "Play next", exact: true }).click();
    await expect(catalog.getByText("Episode 4 is unavailable.", { exact: true })).toBeVisible();
    await openEditor();
    await editor.getByRole("button", { name: "Expected episodes", exact: true }).click();
    await expected.locator("ol > li").getByRole("button", { name: "Remove", exact: true }).click();
    await expected.getByRole("button", { name: "Save expected episodes", exact: true }).click();
    await expect(expected).toHaveCount(0);
    await closeEditor();
    await expect(fourth).toHaveCount(0);
    await openEditor();
    await editor.getByRole("button", { name: "Expected episodes", exact: true }).click();
    await expected.getByRole("button", { name: "History", exact: true }).click();
    await expected
      .getByRole("button", { name: /^Restore / })
      .first()
      .click();
    await respondToConfirmation(page, true);
    await expect(expected).toHaveCount(0);
    await closeEditor();
    await expect(fourth).toContainText("Upcoming fourth");
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await removeLibrary(library.id, schema);
  }
});
