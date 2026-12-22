import { test, expect, openScreen, openRequestForm, enterCredentials } from "./fixtures";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { paginatedNewznabFixture } from "../fixtures/paginated-newznab";

test("release review pages stored results and recovers after automatic history retention", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const title = `Paged album ${randomUUID()}`;
  const indexer = await paginatedNewznabFixture(title);
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid release history test schema");
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  let indexerId: string | undefined;
  try {
    await database.connect();
    await page.goto("/");
    await enterCredentials(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/me")).json();
    await openScreen(page, "Requests");
    const requestForm = await openRequestForm(page);
    await requestForm.getByLabel("Title", { exact: true }).fill(title);
    await requestForm.getByRole("combobox", { name: "Type", exact: true }).selectOption("music");
    await requestForm.getByRole("button", { name: "Request", exact: true }).click();
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await expect(row).toBeVisible();
    const integration = await page.request.post("/api/v1/integrations", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: {
        kind: "newznab",
        name: "Paged indexer",
        baseUrl: indexer.url,
        secret: indexer.secret,
      },
    });
    expect(integration.status()).toBe(201);
    indexerId = (await integration.json()).id as string;
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
    const review = page.getByRole("region", { name: `Releases for ${title}`, exact: true });
    const candidates = review.locator(":scope > ul > li");
    await review.getByRole("combobox", { name: "Indexer", exact: true }).selectOption(indexerId);
    await review.getByRole("combobox", { name: "Format", exact: true }).selectOption("flac");
    await review.getByRole("button", { name: "Search releases", exact: true }).click();
    await expect(candidates).toHaveCount(50, { timeout: 30000 });
    const firstTitles = await candidates.getByRole("heading").allTextContents();
    const next = review.getByRole("button", { name: "Next releases", exact: true });
    const previous = review.getByRole("button", { name: "Previous releases", exact: true });
    await next.click();
    await expect(candidates.first().getByRole("heading")).not.toHaveText(firstTitles[0]!);
    await previous.click();
    await expect(candidates.first().getByRole("heading")).toHaveText(firstTitles[0]!);
    await expect(previous).toBeDisabled();
    for (let offset = 100; offset <= 600; offset += 100) {
      const completed = page.waitForResponse(
        (response) =>
          response.url().includes("/releases?") && response.request().method() === "GET",
      );
      await review.getByRole("button", { name: "Find more releases", exact: true }).click();
      expect((await completed).status()).toBe(200);
      await expect(candidates).toHaveCount(50);
    }
    await expect(
      review.getByRole("button", { name: "Find more releases", exact: true }),
    ).toHaveCount(0);
    expect(indexer.stats()).toEqual({ offsets: [0, 100, 200, 300, 400, 500, 600], errors: [] });
    const seen = new Set<string>();
    for (let index = 0; index < 13; index++) {
      await expect(candidates).toHaveCount(index === 12 ? 7 : 50);
      const titles = await candidates.getByRole("heading").allTextContents();
      for (const item of titles) {
        expect(seen.has(item)).toBe(false);
        seen.add(item);
      }
      if (index < 12) {
        await next.click();
        await expect(candidates.first().getByRole("heading")).not.toHaveText(titles[0]!);
      }
    }
    expect(seen.size).toBe(607);
    expect(seen.has(`${title}.FLAC-0606`)).toBe(true);
    await expect(next).toBeDisabled();
    const selected = await candidates.first().getByRole("heading").textContent();
    await candidates.first().getByRole("button", { name: "Select release", exact: true }).click();
    await expect(review.getByRole("form", { name: selected!, exact: true })).toBeFocused();
    await previous.click();
    await expect(
      review.locator("form").last().getByRole("heading", { name: selected!, exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await review
      .getByRole("navigation", { name: "Release pages", exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("release-pagination-mobile.png") });
    await page
      .getByRole("dialog", { name: `Releases for ${title}`, exact: true })
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
    await expect(candidates).toHaveCount(50);
    await expect(next).toBeEnabled();
    await expect(previous).toBeDisabled();
    await expect(
      review.getByRole("button", { name: "Find more releases", exact: true }),
    ).toHaveCount(0);
    expect(indexer.stats().offsets).toHaveLength(7);
    await database.query(
      `UPDATE "${schema}".release_searches s SET created_at=now()-interval '31 days' FROM "${schema}".requests r WHERE r.id=s.request_id AND r.title=$1`,
      [title],
    );
    await expect
      .poll(
        async () =>
          (
            await database.query(
              `UPDATE "${schema}".jobs SET available_at=now() WHERE kind='release_history_maintenance' AND state='queued' RETURNING id`,
            )
          ).rowCount,
      )
      .toBe(1);
    await expect
      .poll(
        async () =>
          Number(
            (
              await database.query(
                `SELECT count(*) FROM "${schema}".release_searches s JOIN "${schema}".requests r ON r.id=s.request_id WHERE r.title=$1`,
                [title],
              )
            ).rows[0].count,
          ),
        { timeout: 20000 },
      )
      .toBe(0);
    await page
      .getByRole("dialog", { name: `Releases for ${title}`, exact: true })
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
    await expect(candidates).toHaveCount(0);
    await review.getByRole("button", { name: "Search releases", exact: true }).click();
    await expect(candidates).toHaveCount(50, { timeout: 30000 });
    await expect(next).toBeEnabled();
    await expect(previous).toBeDisabled();
    expect(indexer.stats()).toEqual({ offsets: [0, 100, 200, 300, 400, 500, 600, 0], errors: [] });
  } finally {
    try {
      if (indexerId)
        await database.query(`UPDATE "${schema}".integrations SET enabled=false WHERE id=$1`, [
          indexerId,
        ]);
      await indexer.close();
    } finally {
      await database.end();
    }
  }
});
