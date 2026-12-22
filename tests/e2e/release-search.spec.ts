import { test, expect, openScreen, openRequestForm, enterCredentials } from "./fixtures";
import { randomUUID } from "node:crypto";
import { newznabFixture } from "../fixtures/newznab";

test("scheduled release searches persist preferences and respect future starts and disabling", async ({
  page,
}) => {
  const title = `Scheduled album ${randomUUID()}`;
  const indexer = await newznabFixture(title, "<invalid/>");
  let disableIndexer = async () => {};
  try {
    await page.goto("/");
    await enterCredentials(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    await openScreen(page, "Requests");
    const requestForm = await openRequestForm(page);
    await requestForm.getByLabel("Title", { exact: true }).fill(title);
    await requestForm.getByRole("combobox", { name: "Type", exact: true }).selectOption("music");
    await requestForm.getByRole("button", { name: "Request", exact: true }).click();
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await expect(row).toBeVisible();
    const create = await page.request.post("/api/v1/integrations", {
      headers,
      data: {
        kind: "newznab",
        name: "Scheduled indexer",
        baseUrl: indexer.url,
        secret: indexer.secret,
      },
    });
    expect(create.status()).toBe(201);
    const indexerId = (await create.json()).id;
    disableIndexer = async () => {
      const disabled = await page.request.put(`/api/v1/integrations/${indexerId}/enabled`, {
        headers,
        data: { enabled: false },
      });
      expect(disabled.status()).toBe(200);
    };
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
    const review = page.getByRole("region", { name: `Releases for ${title}`, exact: true });
    await review.getByRole("combobox", { name: "Indexer", exact: true }).selectOption(indexerId);
    await review.getByRole("combobox", { name: "Format", exact: true }).selectOption("flac");
    await review.getByText("Search schedule", { exact: true }).click();
    await review.getByLabel("Repeat search", { exact: true }).check();
    await review.getByLabel("Interval (minutes)", { exact: true }).fill("5");
    const future = await page.evaluate(() => {
      const date = new Date(Date.now() + 3600000);
      const pad = (value: number) => String(value).padStart(2, "0");
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    });
    await review.getByLabel("Start time", { exact: true }).fill(future);
    const save = page.waitForResponse(
      (response) =>
        response.url().endsWith("/search-monitor") && response.request().method() === "PUT",
    );
    await review.getByRole("button", { name: "Save search schedule", exact: true }).click();
    expect((await save).status()).toBe(200);
    await expect(review.getByText(/^Next search:/)).toBeVisible();
    expect(indexer.stats()).toEqual({ searches: 0, grabs: 0, errors: [] });
    await page
      .getByRole("dialog", { name: `Releases for ${title}`, exact: true })
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
    await expect(review.getByRole("combobox", { name: "Format", exact: true })).toHaveValue("flac");
    await review.getByText("Search schedule", { exact: true }).click();
    await expect(review.getByLabel("Repeat search", { exact: true })).toBeChecked();
    await expect(review.getByLabel("Interval (minutes)", { exact: true })).toHaveValue("5");
    await review.getByLabel("Repeat search", { exact: true }).uncheck();
    const disable = page.waitForResponse(
      (response) =>
        response.url().endsWith("/search-monitor") && response.request().method() === "PUT",
    );
    await review.getByRole("button", { name: "Save search schedule", exact: true }).click();
    expect((await disable).status()).toBe(200);
    await expect(review.getByText(/^Next search:/)).toHaveCount(0);
    expect(indexer.stats()).toEqual({ searches: 0, grabs: 0, errors: [] });
    await review.getByLabel("Repeat search", { exact: true }).check();
    await review.getByRole("button", { name: "Save search schedule", exact: true }).click();
    const requests = (await (await page.request.get("/api/v1/requests?limit=100")).json()).items;
    const request = requests.find((request: { title: string }) => request.title === title);
    await expect
      .poll(
        async () => {
          const candidates = await (
            await page.request.get(`/api/v1/requests/${request.id}/releases`)
          ).json();
          return candidates.items.length;
        },
        { timeout: 20000 },
      )
      .toBe(3);
    expect(indexer.stats()).toEqual({ searches: 1, grabs: 0, errors: [] });
    await page
      .getByRole("dialog", { name: `Releases for ${title}`, exact: true })
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
    await expect(
      review.getByRole("heading", { name: `${title}.FLAC-TEST`, exact: true }),
    ).toBeVisible();
    await page
      .getByRole("dialog", { name: `Releases for ${title}`, exact: true })
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await row.getByRole("button", { name: "Cancel request", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Cancel request", exact: true })
      .getByRole("button", { name: "Cancel request", exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`/api/v1/requests/${request.id}`)).json()).request.status,
      )
      .toBe("cancelled");
    await expect(review).toHaveCount(0);
    expect(indexer.stats()).toEqual({ searches: 1, grabs: 0, errors: [] });
  } finally {
    await disableIndexer();
    await indexer.close();
  }
});
