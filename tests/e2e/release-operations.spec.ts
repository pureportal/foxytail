import { test, expect, openScreen, openRequestForm } from "./fixtures";
import { randomUUID } from "node:crypto";
import { newznabFixture } from "../fixtures/newznab";

test("manual release searches queue, cancel pending provider reads and finish after review closes", async ({
  page,
}) => {
  const title = `Queued album ${randomUUID()}`;
  const indexer = await newznabFixture(title, "<invalid/>");
  let removeIndexer = async () => {};
  try {
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    const created = await page.request.post("/api/v1/integrations", {
      headers,
      data: {
        kind: "newznab",
        name: "Queued indexer",
        base_url: indexer.url,
        secret: indexer.secret,
      },
    });
    expect(created.status()).toBe(200);
    const indexerId = (await created.json()).id;
    removeIndexer = async () => {
      await page.request.delete(`/api/v1/integrations/${indexerId}`, { headers });
    };
    await openScreen(page, "Requests");
    const requestForm = await openRequestForm(page);
    await requestForm.getByLabel("Title", { exact: true }).fill(title);
    await requestForm.getByRole("combobox", { name: "Type", exact: true }).selectOption("music");
    await requestForm.getByRole("button", { name: "Request", exact: true }).click();
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
    const review = page.getByRole("region", { name: `Releases for ${title}`, exact: true });
    await review.getByRole("combobox", { name: "Indexer", exact: true }).selectOption(indexerId);
    await review.getByRole("combobox", { name: "Format", exact: true }).selectOption("flac");
    const start = async () => {
      const accepted = page.waitForResponse(
        (response) =>
          response.url().endsWith("/release-search") && response.request().method() === "POST",
      );
      await review.getByRole("button", { name: "Search releases", exact: true }).click();
      const response = await accepted;
      expect(response.status()).toBe(202);
      return (await response.json()).id as string;
    };
    indexer.pauseSearch();
    const cancelled = await start();
    await expect.poll(() => indexer.stats().searches, { timeout: 20000 }).toBe(1);
    await review.getByRole("button", { name: "Cancel search", exact: true }).click();
    await expect(
      review.getByRole("button", { name: "Search releases", exact: true }),
    ).toBeEnabled();
    const operation = async (id: string) =>
      (await page.request.get(`/api/v1/provider-operations/${id}`)).json();
    await expect.poll(async () => (await operation(cancelled)).state).toBe("cancelled");
    expect((await operation(cancelled)).result).toBeNull();
    indexer.resumeSearch();
    indexer.pauseSearch();
    const continued = await start();
    await expect.poll(() => indexer.stats().searches, { timeout: 20000 }).toBe(2);
    await page
      .getByRole("dialog", { name: `Releases for ${title}`, exact: true })
      .getByRole("button", { name: "Close", exact: true })
      .click();
    indexer.resumeSearch();
    await expect
      .poll(async () => (await operation(continued)).state, { timeout: 20000 })
      .toBe("ready");
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
    await expect(
      review.getByRole("heading", { name: `${title}.FLAC-TEST`, exact: true }),
    ).toBeVisible();
    expect(indexer.stats()).toEqual({ searches: 2, grabs: 0, errors: [] });
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await removeIndexer();
    await indexer.close();
  }
});
