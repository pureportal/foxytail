import { test, expect, type Page } from "./fixtures";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { poster } from "../fixtures/artwork-media";
import { removeMusicCatalog } from "../fixtures/music-catalog";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  return (await (await page.request.get("/api/v1/auth/me")).json()).csrf as string;
}

async function library(page: Page, csrf: string, kind: "movie" | "anime") {
  const root = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, `source-${randomUUID()}`);
  const directory = kind === "anime" ? path.join(root, "Cowboy Bebop", "Season 01") : root;
  await mkdir(directory, { recursive: true });
  if (kind === "anime") {
    await writeFile(
      path.join(path.dirname(directory), "tvshow.nfo"),
      "<tvshow><title>Cowboy Bebop</title><uniqueid type='anilist' entity='anime'>1</uniqueid></tvshow>",
    );
    await writeFile(
      path.join(directory, "Cowboy Bebop S01E01.nfo"),
      "<episodedetails><title>Asteroid Blues</title><season>1</season><episode>1</episode></episodedetails>",
    );
  }
  await copyFile(
    path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "movies", "Synthetic Movie.mp4"),
    path.join(directory, kind === "anime" ? "Cowboy Bebop S01E01.mp4" : "Artwork sample.mp4"),
  );
  await poster(
    path.join(kind === "anime" ? path.dirname(directory) : directory, "poster.jpg"),
    "teal",
  );
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": csrf },
    data: { name: `Artwork ${kind}`, folders: [{ kind, path: root }] },
  });
  expect(created.status()).toBe(200);
  const id = (await created.json()).id as string;
  let item!: { id: string; artwork: { fingerprint: string } };
  await expect
    .poll(
      async () => {
        const route =
          kind === "anime"
            ? `/api/v1/television/series?library_id=${id}`
            : `/api/v1/items?library_id=${id}`;
        item = (await (await page.request.get(route)).json()).items[0];
        return item?.artwork?.fingerprint;
      },
      { timeout: 30000 },
    )
    .toMatch(/^[a-f0-9]{64}$/);
  return { id, item };
}

test("artwork can be hidden and restored without closing the metadata editor", async ({
  page,
}, testInfo) => {
  const csrf = await signIn(page);
  const created = await library(page, csrf, "movie");
  try {
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByRole("combobox", { name: "Library", exact: true }).selectOption(created.id);
    const image = page.locator(".grid article .artwork img");
    await expect(image).toBeVisible();
    await page.locator(".grid article .catalog-card-art").first().hover();
    await page.getByRole("button", { name: "Edit metadata", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Edit metadata", exact: true });
    await dialog.getByText("Artwork", { exact: true }).click();
    await dialog
      .getByRole("combobox", { name: "Artwork source", exact: true })
      .selectOption("none");
    await dialog.getByRole("button", { name: "Hide artwork", exact: true }).click();
    await expect(image).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Close metadata", exact: true }).click();
    await page.reload();
    await page.getByRole("combobox", { name: "Library", exact: true }).selectOption(created.id);
    await page.locator(".grid article .catalog-card-art").first().hover();
    await page.getByRole("button", { name: "Edit metadata", exact: true }).click();
    await dialog.getByText("Artwork", { exact: true }).click();
    await expect(dialog.getByRole("combobox", { name: "Artwork source", exact: true })).toHaveValue(
      "none",
    );
    await dialog
      .getByRole("combobox", { name: "Artwork source", exact: true })
      .selectOption("local");
    await dialog.getByRole("button", { name: "Use local artwork", exact: true }).click();
    await expect(
      dialog.getByRole("button", { name: "Use local artwork", exact: true }),
    ).toBeEnabled({ timeout: 30000 });
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBe(512);
    await expect(dialog).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() =>
        dialog.getByRole("button", { name: "Close metadata", exact: true }).evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return bounds.top >= 0 && bounds.bottom <= innerHeight;
        }),
      )
      .toBe(true);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await dialog.screenshot({
      path: testInfo.outputPath("artwork-source-mobile.png"),
      animations: "disabled",
    });
  } finally {
    await removeMusicCatalog(process.env.MEDIA_DB_SCHEMA!, created.id);
  }
});

test("AniList artwork search replaces a series poster with an authenticated credited image", async ({
  page,
}, testInfo) => {
  test.skip(process.env.E2E_LIVE_ARTWORK !== "1", "Requires the public AniList API and CDN");
  const csrf = await signIn(page);
  const created = await library(page, csrf, "anime");
  let integration: string | undefined;
  try {
    const configured = await page.request.post("/api/v1/integrations", {
      headers: { "X-CSRF-Token": csrf },
      data: {
        kind: "anilist",
        name: `Artwork ${randomUUID()}`,
        base_url: "https://graphql.anilist.co",
        secret: "",
      },
    });
    expect(configured.status()).toBe(200);
    integration = (await configured.json()).id;
    await page.getByRole("button", { name: "Series", exact: true }).click();
    const section = page.getByRole("region", { name: "Series library" });
    await section.getByRole("button", { name: "Cowboy Bebop", exact: true }).click();
    const image = section.locator(".entity-hero .artwork img");
    await expect(image).toBeVisible();
    const original = await image.getAttribute("src");
    await section.getByRole("button", { name: "Edit", exact: true }).click();
    const editor = page
      .getByRole("dialog", { name: "Edit Cowboy Bebop", exact: true })
      .locator(".artwork-editor");
    await editor
      .getByRole("combobox", { name: "Artwork source", exact: true })
      .selectOption("provider");
    await editor
      .getByRole("combobox", { name: "Artwork provider", exact: true })
      .selectOption(integration!);
    await expect(
      editor.getByRole("button", { name: "Use matched artwork", exact: true }),
    ).toBeVisible();
    await editor.getByLabel("Artwork title", { exact: true }).fill("Cowboy Bebop");
    await editor.getByRole("button", { name: "Find artwork", exact: true }).click();
    const hit = editor
      .getByRole("listitem")
      .filter({ hasText: /^Cowboy Bebop \(1998\)/ })
      .first();
    await hit.getByRole("button", { name: "Use artwork", exact: true }).click();
    await expect(editor.getByRole("combobox", { name: "Artwork source", exact: true })).toHaveValue(
      "provider",
      { timeout: 30000 },
    );
    await expect.poll(() => image.getAttribute("src"), { timeout: 30000 }).not.toBe(original);
    await expect
      .poll(() =>
        image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0),
      )
      .toBe(true);
    const result = await page.request.get(`/api/v1/artwork/series/${created.item.id}`);
    expect(result.headers()["cache-control"]).toBe("private, no-store");
    expect((await result.json()).credit.provider).toBe("anilist");
    await section.screenshot({
      path: testInfo.outputPath("anilist-artwork-source.png"),
      animations: "disabled",
    });
  } finally {
    if (integration)
      await page.request.patch(`/api/v1/integrations/${integration}`, {
        data: { enabled: false },
        headers: { "X-CSRF-Token": csrf },
      });
    await removeMusicCatalog(process.env.MEDIA_DB_SCHEMA!, created.id);
  }
});
