import { providerCacheSignature } from "./provider-cache";
import { expect, type Page } from "@playwright/test";
import pg from "pg";
import { copyFile, mkdir, writeFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { removeMusicCatalog } from "./music-catalog";
import { sectionFolder } from "../support/library-sections";

export async function providerMetadataWorkflow(page: Page) {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await database.connect();
  let integration: string | undefined;
  let ownedLibrary: string | undefined;
  const title = `Provider-${randomUUID()}`;
  const root = path.resolve("data", schema, title);
  const folder = sectionFolder(root, "movie");
  const sidecar = path.join(folder, `${title}.nfo`);
  try {
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    await mkdir(folder, { recursive: true });
    await copyFile(
      path.resolve("data", schema, "movies", "Synthetic Movie.mp4"),
      path.join(folder, `${title}.mp4`),
    );
    const created = await page.request.post("/api/v1/libraries", {
      headers,
      data: { name: title, roots: [{ folder: root }] },
    });
    expect(created.status()).toBe(200);
    ownedLibrary = (await created.json()).id;
    const items = async () =>
      (await (await page.request.get(`/api/v1/items?library_id=${ownedLibrary}`)).json()).items;
    await expect.poll(async () => (await items()).length, { timeout: 30000 }).toBe(1);
    const item = (await items())[0].id;
    const library = ownedLibrary!;
    const edited = await page.request.patch(`/api/v1/items/${item}`, {
      headers,
      data: {
        title,
        metadata: { overview: "Initial overview", year: 2025 },
        locked_fields: ["title"],
      },
    });
    expect(edited.status()).toBe(204);
    const configured = await page.request.post("/api/v1/integrations", {
      headers,
      data: {
        kind: "tmdb",
        name: title,
        base_url: "https://api.themoviedb.org",
        secret: "Not a live provider key",
        options: { cache_ttl_seconds: 3600 },
      },
    });
    expect(configured.status()).toBe(200);
    integration = (await configured.json()).id;
    const signature = await providerCacheSignature(database, schema, integration!);
    const patch = {
      provider: "tmdb",
      reference: { entity: "movie", id: "42", locale: "en" },
      fields: { title: "Provider title", overview: "Fetched movie overview", year: 2026 },
      external_ids: { "tmdb:movie": { entity: "movie", id: "42" } },
      fetched_at: new Date().toISOString(),
      attribution: "This product uses the TMDB API but is not endorsed or certified by TMDB.",
    };
    await database.query(
      `INSERT INTO ${schema}.provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'movie','42','en',$2,now()+interval '1 hour',$3)`,
      [integration, patch, signature],
    );
    await page.goto("/");
    const movie = page
      .getByRole("region", { name: "Recently added movies", exact: true })
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: title, exact: true }) });
    await movie.getByRole("button", { name: /^More for / }).click();
    await page.getByRole("menuitem", { name: "Edit metadata", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit metadata", exact: true });
    for (const field of ["Overview", "Year"]) {
      const reset = editor.getByRole("button", { name: `Use sources for ${field}`, exact: true });
      await expect(reset).toBeVisible();
      await reset.click();
      await expect(reset).toHaveCount(0);
    }
    await editor.getByText("Provider", { exact: true }).click();
    await editor
      .getByRole("combobox", { name: "Metadata provider", exact: true })
      .selectOption({ label: title });
    await editor.getByLabel("Movie ID", { exact: true }).fill("42");
    await editor.getByRole("button", { name: "Refresh metadata", exact: true }).click();
    await expect(
      editor.getByRole("button", { name: "Refresh metadata", exact: true }),
    ).toBeEnabled();
    await editor.getByRole("button", { name: "Details", exact: true }).click();
    await expect(editor.getByRole("textbox", { name: "Overview", exact: true })).toHaveValue(
      "Fetched movie overview",
    );
    await expect(editor.getByLabel("Year", { exact: true })).toHaveValue("2026");
    await editor.getByRole("button", { name: "History", exact: true }).click();
    await expect(
      editor
        .getByRole("row")
        .filter({ has: page.getByRole("cell", { name: "Overview", exact: true }) }),
    ).toContainText("TMDB");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await editor.getByRole("button", { name: "Close metadata", exact: true }).click();
    await writeFile(
      sidecar,
      "<movie><title>Sidecar title</title><plot>Sidecar overview</plot></movie>",
    );
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("switch", { name: "Advanced settings", exact: true }).check();
    await page.getByRole("tab", { name: "Libraries", exact: true }).click();
    const libraries = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Libraries", exact: true }) });
    const logo = page.getByRole("img", { name: "TMDB", exact: true });
    await page.getByRole("tab", { name: "About", exact: true }).click();
    await expect(logo).toBeVisible();
    expect(
      await logo.evaluate((element) => (element as HTMLImageElement).naturalWidth),
    ).toBeGreaterThan(0);
    await page.getByRole("tab", { name: "Libraries", exact: true }).click();
    const movieLibrary = libraries.getByRole("listitem").filter({ hasText: title });
    await movieLibrary.getByRole("button", { name: "Metadata sources", exact: true }).click();
    const policy = page.getByRole("dialog", { name: "Metadata sources", exact: true });
    await policy
      .getByRole("group", { name: "Default", exact: true })
      .getByRole("combobox", { name: "First choice", exact: true })
      .selectOption("provider");
    await policy.getByRole("combobox", { name: "Field", exact: true }).selectOption("overview");
    await policy.getByRole("button", { name: "Add field", exact: true }).click();
    await policy
      .getByRole("group", { name: "Overview", exact: true })
      .getByRole("combobox", { name: "First choice", exact: true })
      .selectOption("nfo");
    await policy.getByRole("button", { name: "Save metadata sources", exact: true }).click();
    await expect(policy).not.toBeVisible();
    await movieLibrary.getByRole("button", { name: "Scan", exact: true }).click();
    await expect(async () => {
      const response = await page.request.get(`/api/v1/items/${item}/metadata`);
      expect(response.status()).toBe(200);
      expect((await response.json()).metadata.overview).toBe("Sidecar overview");
    }).toPass({ timeout: 15000 });
    await movieLibrary.getByRole("button", { name: "Metadata sources", exact: true }).click();
    await expect(
      policy
        .getByRole("group", { name: "Default", exact: true })
        .getByRole("combobox", { name: "First choice", exact: true }),
    ).toHaveValue("provider");
    await policy
      .getByRole("group", { name: "Overview", exact: true })
      .getByRole("button", { name: "Remove field", exact: true })
      .click();
    await policy.getByRole("button", { name: "Save metadata sources", exact: true }).click();
    await expect(policy).not.toBeVisible();
    await expect(async () => {
      const response = await page.request.get(`/api/v1/items/${item}/metadata`);
      expect(response.status()).toBe(200);
      expect((await response.json()).metadata.overview).toBe("Fetched movie overview");
    }).toPass({ timeout: 15000 });
    const storedPolicy = await page.request.get(`/api/v1/libraries/${library}/metadata-policy`);
    expect((await storedPolicy.json()).order).toEqual(["file", "nfo", "tags", "provider", "user"]);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await movie.getByRole("button", { name: /^More for / }).click();
    await page.getByRole("menuitem", { name: "Edit metadata", exact: true }).click();
    await editor.getByText("History", { exact: true }).click();
    await editor
      .getByRole("button", { name: `Restore ${title}`, exact: true })
      .last()
      .click();
    await expect(editor.getByRole("textbox", { name: "Overview", exact: true })).toHaveValue("");
    await editor.getByRole("button", { name: "Close metadata", exact: true }).click();
  } finally {
    await rm(sidecar, { force: true });
    if (integration) {
      await database.query(`DELETE FROM ${schema}.provider_operations WHERE integration_id=$1`, [
        integration,
      ]);
      await database.query(`DELETE FROM ${schema}.integrations WHERE id=$1`, [integration]);
    }
    await database.end();
    if (ownedLibrary) await removeMusicCatalog(schema, ownedLibrary);
  }
}
