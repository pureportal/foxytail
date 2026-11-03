import { providerCacheSignature } from "../fixtures/provider-cache";
import { test, expect, openScreen } from "./fixtures";
import { createHash } from "node:crypto";
import pg from "pg";

test("provider search resolves canonical requests and keeps season and episode identities separate", async ({
  page,
}) => {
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
  try {
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const configured = await page.request.post("/api/v1/integrations", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: {
        kind: "tmdb",
        name: "Requester provider verification",
        base_url: "https://api.themoviedb.org",
        secret: "Controlled cache fixture",
        options: { cache_ttl_seconds: 3600 },
      },
    });
    expect(configured.status()).toBe(200);
    integration = (await configured.json()).id;
    const signature = await providerCacheSignature(database, schema, integration!);
    for (const [kind, entity, title] of [
      ["movie", "movie", "Provider Film"],
      ["series", "tv", "Provider Series"],
    ]) {
      const reference = { entity, id: "42000", locale: "en" };
      const items = [
        {
          provider: "tmdb",
          reference,
          kind,
          title,
          original_title: null,
          year: 2026,
          artist: null,
          disambiguation: null,
        },
      ];
      const hash = createHash("sha256")
        .update(JSON.stringify([kind, entity, "Provider title", "en", 1]))
        .digest("hex");
      await database.query(
        `INSERT INTO ${schema}.provider_search_cache(integration_id,query_hash,results,expires_at,configuration_signature) VALUES($1,$2,$3,now()+interval '1 hour',$4)`,
        [integration, hash, { page: 1, next_page: null, items }, signature],
      );
      await database.query(
        `INSERT INTO ${schema}.provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,$2,'42000','en',$3,now()+interval '1 hour',$4)`,
        [
          integration,
          entity,
          {
            provider: "tmdb",
            reference,
            fields: {
              title,
              year: 2026,
              ...(kind === "series" ? { seasons: [{ number: 1 }] } : {}),
            },
            external_ids: { [`tmdb:${entity}`]: { entity, id: "42000" } },
            fetched_at: new Date().toISOString(),
            attribution: "This product uses the TMDB API but is not endorsed or certified by TMDB.",
          },
          signature,
        ],
      );
    }
    await database.query(
      `INSERT INTO ${schema}.provider_scope_cache(integration_id,entity,external_id,locale,scope,expires_at,configuration_signature) VALUES($1,'tv/42000/season','1','en',$2,now()+interval '1 hour',$3)`,
      [
        integration,
        JSON.stringify([
          { season: 1, episode: 1, provider_id: "420001", title: "First", air_date: "2026-01-01" },
          { season: 1, episode: 2, provider_id: "420002", title: "Second", air_date: "2026-01-02" },
        ]),
        signature,
      ],
    );
    await openScreen(page, "Requests");
    const form = page.getByRole("region", { name: "Provider requests", exact: true });
    const search = async (kind: "movie" | "series", result: string) => {
      await page.getByRole("button", { name: "Request a title", exact: true }).click();
      await form.getByRole("combobox", { name: "Media type", exact: true }).selectOption(kind);
      const provider = form.getByRole("combobox", { name: "Search provider", exact: true });
      if (await provider.count()) await provider.selectOption(integration!);
      await form.getByRole("button", { name: "Search options", exact: true }).click();
      await form.getByRole("textbox", { name: "Language", exact: true }).fill("en");
      await form.getByRole("textbox", { name: "Search", exact: true }).fill("Provider title");
      await form.getByRole("button", { name: "Search titles", exact: true }).click();
      await expect(form.getByRole("heading", { name: result, exact: true })).toBeVisible();
    };
    await search("movie", "Provider Film (2026)");
    await form.getByRole("button", { name: "Request title", exact: true }).click();
    await expect(
      page
        .locator(".request-list")
        .getByRole("heading", { name: "Provider Film (2026)", exact: true }),
    ).toBeVisible();
    await search("series", "Provider Series (2026)");
    await form.getByRole("combobox", { name: "Request scope", exact: true }).selectOption("season");
    await form.getByLabel("Season", { exact: true }).fill("1");
    await form.getByRole("button", { name: "Request title", exact: true }).click();
    await expect(
      page
        .locator(".request-list")
        .getByRole("heading", { name: "Provider Series (2026)", exact: true }),
    ).toHaveCount(1);
    await search("series", "Provider Series (2026)");
    await form
      .getByRole("combobox", { name: "Request scope", exact: true })
      .selectOption("episode");
    await form.getByLabel("Episode", { exact: true }).fill("2");
    await form.getByRole("button", { name: "Request title", exact: true }).click();
    await expect(
      page
        .locator(".request-list")
        .getByRole("heading", { name: "Provider Series (2026)", exact: true }),
    ).toHaveCount(2);
    const requests = await (await page.request.get("/api/v1/requests")).json();
    const scoped = requests.filter(
      (request: { provider: string }) => request.provider === "tmdb:tv",
    );
    expect(scoped).toHaveLength(2);
    expect(new Set(scoped.map((request: { id: string }) => request.id)).size).toBe(2);
    for (const request of scoped) {
      const detail = await (await page.request.get(`/api/v1/requests/${request.id}`)).json();
      expect(detail.episodes).toHaveLength(request.scope.type === "season" ? 2 : 1);
      expect(detail.episodes.every((episode: { available: boolean }) => !episode.available)).toBe(
        true,
      );
    }
  } finally {
    if (integration) {
      const identity = await (await page.request.get("/api/v1/auth/me")).json();
      await page.request.patch(`/api/v1/integrations/${integration}`, {
        headers: { "X-CSRF-Token": identity.csrf },
        data: { enabled: false },
      });
    }
    await database.end();
  }
});
