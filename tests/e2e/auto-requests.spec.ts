import pg from "pg";
import { expect, test, enterCredentials } from "./fixtures";
import { discoverFixture } from "./support/discover-fixture";

function database() {
  return new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
}

test("top rated series are auto requested above a minimum median rating", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await discoverFixture(page);
  const saved: { path: string; body: unknown }[] = [];
  let rule: unknown = null;
  await page.route("**/api/v1/auto-request-rules**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as {
        kind: string;
        list: string;
        enabled: boolean;
        top: number;
        minimumRating: number | null;
      };
      saved.push({ path: url.pathname, body });
      rule = { ...body, requested: 0, lastRunAt: null, lastError: null };
      await route.fulfill({ json: rule });
      return;
    }
    await route.fulfill({ json: { items: rule ? [rule] : [], nextCursor: null } });
  });
  await page.goto("/discover?kind=series");
  const row = page.getByRole("region", { name: "Top rated", exact: true });
  await row.getByRole("button", { name: "Auto request", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Auto request Top rated" });
  await dialog
    .getByRole("group", { name: "Titles to request" })
    .getByRole("button", { name: "Top 5", exact: true })
    .click();
  const rating = dialog.getByRole("group", { name: "Minimum median rating" });
  await expect(rating.getByRole("button", { name: "Any", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await rating.getByRole("button", { name: "7.5+", exact: true }).click();
  await dialog.getByRole("button", { name: "Turn on", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(saved).toEqual([
    {
      path: "/api/v1/auto-request-rules",
      body: { kind: "series", list: "top_rated", enabled: true, top: 5, minimumRating: 7.5 },
    },
  ]);
  await expect(row.getByRole("button", { name: "Auto request", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const list of ["New releases", "Coming soon", "Trending", "Popular"])
    await expect(
      page
        .getByRole("region", { name: list, exact: true })
        .getByRole("button", { name: "Auto request", exact: true }),
    ).toBeVisible();
  await row.getByRole("button", { name: "Auto request", exact: true }).click();
  await expect(
    page
      .getByRole("dialog", { name: "Auto request Top rated" })
      .getByRole("group", { name: "Minimum median rating" })
      .getByRole("button", { name: "7.5+", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("the server keeps list rules with ratings and works through franchises", async ({ page }) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  const db = database();
  await db.connect();
  try {
    await db.query(
      `INSERT INTO "${schema}".tmdb_collections(provider_id,name,parts,fetched_at) VALUES('990001','Auto Saga',ARRAY['movie:990002','movie:990003'],now())`,
    );
    await db.query(
      `INSERT INTO "${schema}".tmdb_titles(entity,provider_id,title,release_date,fetched_at) VALUES('movie','990002','Auto Saga One','2020-01-01',now()),('movie','990003','Auto Saga Two',NULL,now())`,
    );
    await page.goto("/");
    await enterCredentials(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const { csrf } = await (await page.request.get("/api/v1/me")).json();
    const put = (path: string, data: unknown) =>
      page.request.put(path, { headers: { "X-CSRF-Token": csrf }, data });
    const save = (data: unknown) =>
      page.request.post("/api/v1/auto-request-rules", { headers: { "X-CSRF-Token": csrf }, data });
    const rule = await save({
      kind: "series",
      list: "top_rated",
      enabled: true,
      top: 5,
      minimumRating: 7.5,
    });
    expect(rule.status()).toBe(200);
    expect(await rule.json()).toEqual(
      expect.objectContaining({
        kind: "series",
        list: "top_rated",
        enabled: true,
        top: 5,
        minimumRating: 7.5,
      }),
    );
    const invalid = await save({
      kind: "anime",
      list: "new",
      enabled: true,
      top: 10,
      minimumRating: 11,
    });
    expect(invalid.status()).toBe(400);
    expect(
      (
        await save({
          kind: "anime_movie",
          list: "upcoming",
          enabled: false,
          top: 10,
          minimumRating: null,
        })
      ).status(),
    ).toBe(200);
    const franchise = await put("/api/v1/franchises/collection-990001/auto-request", {
      enabled: true,
    });
    expect(franchise.status()).toBe(200);
    expect(await franchise.json()).toEqual(
      expect.objectContaining({ enabled: true, requested: 0 }),
    );
    expect(
      (await put("/api/v1/franchises/collection-990009/auto-request", { enabled: true })).status(),
    ).toBe(404);
    await expect
      .poll(
        async () =>
          (
            await db.query(
              `SELECT (SELECT last_run_at IS NOT NULL FROM "${schema}".auto_request_rules WHERE kind='series' AND list='top_rated') AND (SELECT last_run_at IS NOT NULL FROM "${schema}".auto_request_franchises WHERE franchise_id='collection-990001') AS ran`,
            )
          ).rows[0].ran,
        { timeout: 60000 },
      )
      .toBe(true);
    const disabled = await put("/api/v1/franchises/collection-990001/auto-request", {
      enabled: false,
    });
    expect(await disabled.json()).toEqual(expect.objectContaining({ enabled: false }));
  } finally {
    await db.query(`DELETE FROM "${schema}".auto_request_franchises`);
    await db.query(`DELETE FROM "${schema}".auto_request_rules`);
    await db.query(`DELETE FROM "${schema}".tmdb_titles WHERE provider_id IN ('990002','990003')`);
    await db.query(`DELETE FROM "${schema}".tmdb_collections WHERE provider_id='990001'`);
    await db.end();
  }
});
