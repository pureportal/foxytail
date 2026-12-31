import type { DiscoverSeason } from "@foxytail/contracts";
import { expect, test, type Page } from "./fixtures";
import { discoverDetails } from "./support/discover-details";
import { discoverFixture } from "./support/discover-fixture";
import { forgetLayoutShifts, layoutShifts, recordLayoutShifts } from "./support/layout-shifts";

const integrationId = "2a7d0c4e-5b1f-4e3a-9c8d-7e6f5a4b3c21";

const seasons: DiscoverSeason[] = [
  { number: 0, name: "Specials", episodes: 1, airDate: "2024-12-01" },
  { number: 1, name: "Season 1", episodes: 10, airDate: "2025-07-11" },
  { number: 2, name: "Season 2", episodes: 8, airDate: "2026-10-02" },
];

async function openSeries(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await discoverFixture(page);
  await page.route("**/api/v1/title-details?**", (route) =>
    route.fulfill({ json: discoverDetails(integrationId, { runtime: 51 }, { seasons }) }),
  );
  await page.route("**/api/v1/libraries**", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "shows",
            name: "Shows",
            kinds: ["series"],
            folders: [],
            count: 1,
            available: true,
            protected: false,
            balanced: false,
          },
        ],
        nextCursor: null,
      },
    }),
  );
  await page.route("**/api/v1/integrations**", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "indexer",
            kind: "newznab",
            name: "Indexer",
            baseUrl: "https://index.example.test",
            enabled: true,
          },
        ],
        nextCursor: null,
      },
    }),
  );
  const scopes: unknown[] = [];
  await page.route("**/api/v1/requests/from-provider", (route) => {
    scopes.push(route.request().postDataJSON().scope);
    return route.fulfill({ status: 202, json: { id: "op" } });
  });
  await page.route("**/api/v1/jobs/op", (route) =>
    route.fulfill({
      json: {
        id: "op",
        operation: "request",
        status: "completed",
        result: { type: "request", request: { id: "request", status: "requested" } },
        error: null,
        expiresAt: "2030-01-01T00:00:00Z",
      },
    }),
  );
  await page.goto("/discover?kind=series");
  await page
    .getByRole("region", { name: "Trending", exact: true })
    .getByRole("button", { name: /^Nightfall Protocol,/ })
    .click();
  const view = page.getByRole("region", { name: "Nightfall Protocol", exact: true });
  const choices = view.getByRole("group", { name: "Seasons", exact: true });
  await expect(choices).toBeVisible();
  return { view, choices, scopes };
}

test("seasons show their year and episodes, with specials apart from the full series", async ({
  page,
}) => {
  await page.setViewportSize({ width: 833, height: 966 });
  const { choices } = await openSeries(page);
  await expect(choices.getByRole("checkbox")).toHaveCount(4);
  await expect(choices.locator("label")).toHaveText([
    /^All seasons\s*18 episodes$/,
    /^Season 1\s*2025\s*10 episodes$/,
    /^Season 2\s*2026\s*8 episodes$/,
    /^Specials\s*2024\s*1 episode$/,
  ]);
  await expect(choices.getByRole("checkbox", { name: /^All seasons/ })).toBeChecked();
});

test("chosen seasons are requested without moving the page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await recordLayoutShifts(page);
  const { view, choices, scopes } = await openSeries(page);
  const episode = view.getByRole("textbox", { name: "Episode", exact: true });
  const all = choices.getByRole("checkbox", { name: /^All seasons/ });
  await expect(view.getByRole("combobox", { name: "Audio", exact: true })).toBeVisible();
  await expect(episode).toBeHidden();
  await forgetLayoutShifts(page);
  await choices.getByRole("checkbox", { name: /^Season 2/ }).check();
  await expect(all).not.toBeChecked();
  await expect(episode).toBeVisible();
  await choices.getByRole("checkbox", { name: /^Season 1/ }).check();
  await expect(episode).toBeHidden();
  await view.getByRole("button", { name: "Request and download", exact: true }).click();
  await expect(view.getByRole("button", { name: "View request", exact: true })).toBeVisible();
  await expect(choices.getByRole("checkbox", { name: /^Season 1/ })).toBeDisabled();
  expect(scopes).toEqual([
    { type: "season", season: 1 },
    { type: "season", season: 2 },
  ]);
  expect(await layoutShifts(page)).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("seasons stay on one line and every control fits the screen", async ({ page }) => {
    const { view, choices } = await openSeries(page);
    const tops = await choices
      .locator("label")
      .evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
    await choices.getByRole("checkbox", { name: /^Specials/ }).check();
    await expect(view.getByRole("textbox", { name: "Episode", exact: true })).toBeVisible();
    for (const control of [
      view.getByRole("button", { name: "Request and download", exact: true }),
      view.getByRole("button", { name: "Follow", exact: true }),
      view.getByRole("textbox", { name: "Episode", exact: true }),
    ]) {
      const box = (await control.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
  });
});
