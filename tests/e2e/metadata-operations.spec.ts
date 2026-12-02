import { providerCacheSignature } from "../fixtures/provider-cache";
import { test, expect, cardAction, recentlyAdded } from "./fixtures";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import pg from "pg";
import { removeMusicCatalog } from "../fixtures/music-catalog";
import { sectionFolder } from "../support/library-sections";

test("metadata refresh queues, cancels and finishes after its editor closes without changing another item", async ({
  page,
}) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema))
    throw new Error("Invalid metadata-operation fixture schema");
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const headers = { "X-CSRF-Token": identity.csrf };
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await database.connect();
  const name = `Metadata-${randomUUID()}`;
  const root = path.resolve("data", schema, name);
  const folder = sectionFolder(root, "movie");
  await mkdir(folder, { recursive: true });
  for (const title of ["first", "second"]) {
    await copyFile(
      path.resolve("data", schema, "movies", "Synthetic Movie.mp4"),
      path.join(folder, `${title}.mp4`),
    );
    await writeFile(
      path.join(folder, `${title}.nfo`),
      `<movie><title>${name}-${title}</title></movie>`,
    );
  }
  const created = await page.request.post("/api/v1/libraries", {
    headers,
    data: { name, roots: [{ folder: root }] },
  });
  expect(created.status()).toBe(200);
  const library = await created.json();
  let integration: string | undefined;
  let locked = false;
  const scope = `foxytail:${schema}:Provider`;
  try {
    const configured = await page.request.post("/api/v1/integrations", {
      headers,
      data: {
        name,
        kind: "tmdb",
        base_url: "https://api.themoviedb.org",
        secret: randomUUID(),
        options: { cache_ttl_seconds: 3600 },
      },
    });
    expect(configured.status()).toBe(200);
    integration = (await configured.json()).id;
    const signature = await providerCacheSignature(database, schema, integration!);
    const patch = {
      provider: "tmdb",
      reference: { entity: "movie", id: "42", locale: "en" },
      fields: { title: "Provider title", overview: "First fetched overview" },
      external_ids: { "tmdb:movie": { entity: "movie", id: "42" } },
      fetched_at: new Date().toISOString(),
      attribution: "This product uses the TMDB API but is not endorsed or certified by TMDB.",
    };
    await database.query(
      `INSERT INTO "${schema}".provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'movie','42','en',$2,now()+interval '1 hour',$3)`,
      [integration, patch, signature],
    );
    const items = async () =>
      (await (await page.request.get(`/api/v1/items?library_id=${library.id}`)).json()).items;
    await expect.poll(async () => (await items()).length, { timeout: 30000 }).toBe(2);
    const item = (await items()).find(
      (entry: { title: string }) => entry.title === `${name}-first`,
    );
    expect(item).toBeTruthy();
    const editor = page.getByRole("dialog", { name: "Edit metadata", exact: true });
    const shelf = page.getByRole("region", { name: "Recently added movies", exact: true });
    const open = async (title: string) => {
      const card = shelf
        .getByRole("listitem")
        .filter({ has: page.getByRole("button", { name: title, exact: true }) });
      await cardAction(page, card, "Edit metadata");
      await expect(editor.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(title);
    };
    await recentlyAdded(page, "movies", `${name}-second`);
    await open(`${name}-first`);
    await editor.getByText("Provider", { exact: true }).click();
    await editor
      .getByRole("combobox", { name: "Metadata provider", exact: true })
      .selectOption(integration!);
    await editor.getByLabel("Movie ID", { exact: true }).fill("42");
    const start = async () => {
      const response = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/v1/items/${item.id}/metadata/refresh`) &&
          response.request().method() === "POST",
      );
      await editor.getByRole("button", { name: "Refresh metadata", exact: true }).click();
      const accepted = await response;
      expect(accepted.status()).toBe(202);
      return (await accepted.json()).id as string;
    };
    await database.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [scope]);
    locked = true;
    const cancelled = await start();
    await expect(editor.getByRole("button", { name: "Cancel refresh", exact: true })).toBeEnabled();
    const cancelResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/provider-operations/${cancelled}`) &&
        response.request().method() === "DELETE",
    );
    await editor.getByRole("button", { name: "Cancel refresh", exact: true }).click();
    expect((await cancelResponse).status()).toBe(204);
    await expect(
      editor.getByRole("button", { name: "Refresh metadata", exact: true }),
    ).toBeEnabled();
    expect(
      (await (await page.request.get(`/api/v1/provider-operations/${cancelled}`)).json()).state,
    ).toBe("cancelled");
    const completed = await start();
    expect(completed).not.toBe(cancelled);
    await database.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [scope]);
    locked = false;
    await expect(editor.getByRole("button", { name: "Refresh metadata", exact: true })).toBeEnabled(
      { timeout: 20000 },
    );
    await editor.getByRole("button", { name: "Details", exact: true }).click();
    await expect(editor.getByRole("textbox", { name: "Overview", exact: true })).toHaveValue(
      "First fetched overview",
    );
    await editor.getByRole("button", { name: "Provider", exact: true }).click();
    await editor
      .getByRole("combobox", { name: "Metadata provider", exact: true })
      .selectOption(integration!);
    await editor.getByLabel("Movie ID", { exact: true }).fill("42");
    await database.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [scope]);
    locked = true;
    patch.fields.overview = "Refresh finished after closing";
    patch.fetched_at = new Date().toISOString();
    await database.query(`UPDATE "${schema}".provider_cache SET patch=$2 WHERE integration_id=$1`, [
      integration,
      patch,
    ]);
    const background = await start();
    await editor.getByRole("button", { name: "Close metadata", exact: true }).click();
    await expect(editor).toHaveCount(0);
    await open(`${name}-second`);
    await database.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [scope]);
    locked = false;
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`/api/v1/provider-operations/${background}`)).json())
            .state,
        { timeout: 20000 },
      )
      .toBe("ready");
    await expect(editor.getByRole("textbox", { name: "Overview", exact: true })).toHaveValue("");
    await expect(editor.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(
      `${name}-second`,
    );
    const refreshed = await (await page.request.get(`/api/v1/items/${item.id}/metadata`)).json();
    expect(refreshed.metadata.overview).toBe("Refresh finished after closing");
    await editor.getByRole("button", { name: "Close metadata", exact: true }).click();
    await database.query(`UPDATE "${schema}".integrations SET base_url=$2 WHERE id=$1`, [
      integration,
      `https://changed-${integration}.test`,
    ]);
    await open(`${name}-first`);
    await expect(editor.getByRole("textbox", { name: "Overview", exact: true })).toHaveValue(
      "Refresh finished after closing",
    );
    await editor.getByText("Provider", { exact: true }).click();
    await editor
      .getByRole("combobox", { name: "Metadata provider", exact: true })
      .selectOption(integration!);
    await editor.getByLabel("Movie ID", { exact: true }).fill("42");
    const invalidated = await start();
    const operation = async () =>
      await (await page.request.get(`/api/v1/provider-operations/${invalidated}`)).json();
    await expect
      .poll(async () => (await operation()).error_code, { timeout: 30000 })
      .toBe("provider_unavailable");
    expect((await operation()).state).toBe("queued");
    await editor.getByRole("button", { name: "Cancel refresh", exact: true }).click();
    await expect(
      editor.getByRole("button", { name: "Refresh metadata", exact: true }),
    ).toBeEnabled();
    patch.fields.overview = "Current configuration response";
    patch.fetched_at = new Date().toISOString();
    const currentSignature = await providerCacheSignature(database, schema, integration!);
    await database.query(
      `UPDATE "${schema}".provider_cache SET patch=$2,configuration_signature=$3 WHERE integration_id=$1`,
      [integration, patch, currentSignature],
    );
    await start();
    await expect(editor.getByRole("button", { name: "Refresh metadata", exact: true })).toBeEnabled(
      { timeout: 30000 },
    );
    await editor.getByRole("button", { name: "Details", exact: true }).click();
    await expect(editor.getByRole("textbox", { name: "Overview", exact: true })).toHaveValue(
      "Current configuration response",
    );
    await editor.getByRole("button", { name: "Close metadata", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    if (locked) await database.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [scope]);
    if (integration) {
      await database.query(`DELETE FROM "${schema}".provider_operations WHERE integration_id=$1`, [
        integration,
      ]);
      await database.query(`DELETE FROM "${schema}".integrations WHERE id=$1`, [integration]);
    }
    await database.end();
    await removeMusicCatalog(schema, library.id);
  }
});
