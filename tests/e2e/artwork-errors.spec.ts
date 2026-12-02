import { test, expect } from "./fixtures";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { poster } from "../fixtures/artwork-media";
import { removeMusicCatalog } from "../fixtures/music-catalog";
import { sectionFolder } from "../support/library-sections";

test("invalid provider references show a recovery action and preserve the selected artwork", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const csrf = (await (await page.request.get("/api/v1/auth/me")).json()).csrf as string;
  const root = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, `artwork-error-${randomUUID()}`);
  const series = path.join(sectionFolder(root, "anime"), "Artwork series");
  const season = path.join(series, "Season 01");
  await mkdir(season, { recursive: true });
  await copyFile(
    path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "movies", "Synthetic Movie.mp4"),
    path.join(season, "Artwork series S01E01.mp4"),
  );
  await writeFile(
    path.join(series, "tvshow.nfo"),
    "<tvshow><title>Artwork series</title></tvshow>",
  );
  await writeFile(
    path.join(season, "Artwork series S01E01.nfo"),
    "<episodedetails><title>Opening</title><season>1</season><episode>1</episode></episodedetails>",
  );
  await poster(path.join(series, "poster.jpg"), "teal");
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": csrf },
    data: { name: "Artwork recovery", roots: [{ folder: root }] },
  });
  expect(created.status()).toBe(200);
  const library = (await created.json()).id as string;
  let integration: string | undefined;
  try {
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`/api/v1/television/series?library_id=${library}`)).json())
            .items[0]?.artwork?.fingerprint,
        { timeout: 30000 },
      )
      .toMatch(/^[a-f0-9]{64}$/);
    const configured = await page.request.post("/api/v1/integrations", {
      headers: { "X-CSRF-Token": csrf },
      data: {
        kind: "anilist",
        name: "Artwork recovery",
        base_url: "https://graphql.anilist.co",
        secret: "",
      },
    });
    expect(configured.status()).toBe(200);
    integration = (await configured.json()).id;
    await page.getByRole("button", { name: "Series", exact: true }).click();
    const section = page.getByRole("region", { name: "Series library" });
    await section.getByRole("button", { name: "Artwork series", exact: true }).click();
    const image = section.locator(".entity-hero .artwork img");
    await expect(image).toBeVisible();
    const source = await image.getAttribute("src");
    await section.getByRole("button", { name: "Edit", exact: true }).click();
    const editor = page
      .getByRole("dialog", { name: "Edit Artwork series", exact: true })
      .locator(".artwork-editor");
    await editor
      .getByRole("combobox", { name: "Artwork source", exact: true })
      .selectOption("provider");
    await editor
      .getByRole("combobox", { name: "Artwork provider", exact: true })
      .selectOption(integration!);
    await editor.getByText("Provider ID", { exact: true }).click();
    await editor.getByLabel("Artwork provider ID", { exact: true }).fill("2147483648");
    await editor.getByRole("button", { name: "Use artwork", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Check the provider ID and media type.");
    await expect(editor.getByRole("button", { name: "Use artwork", exact: true })).toBeEnabled();
    await expect(image).toHaveAttribute("src", source!);
    await section.screenshot({
      path: testInfo.outputPath("artwork-provider-error.png"),
      animations: "disabled",
    });
  } finally {
    if (integration)
      await page.request.patch(`/api/v1/integrations/${integration}`, {
        headers: { "X-CSRF-Token": csrf },
        data: { enabled: false },
      });
    await removeMusicCatalog(process.env.MEDIA_DB_SCHEMA!, library);
  }
});
