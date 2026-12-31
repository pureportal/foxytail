import type { DiscoverItem } from "@foxytail/contracts";
import { expect, test, type Page } from "./fixtures";
import { discoverDetails } from "./support/discover-details";
import { discoverFixture } from "./support/discover-fixture";
import { forgetLayoutShifts, layoutShifts, recordLayoutShifts } from "./support/layout-shifts";

const integrationId = "2a7d0c4e-5b1f-4e3a-9c8d-7e6f5a4b3c21";

function title(id: string, name: string, extra: Partial<DiscoverItem> = {}): DiscoverItem {
  return {
    id,
    entity: "movie",
    kind: "movie",
    title: name,
    creators: [],
    year: 2026,
    releaseDate: "2026-05-01",
    overview:
      "A relentless journey that follows unlikely allies as they chase an impossible dream.",
    rating: 7.1,
    votes: 120,
    poster: "poster-3.jpg",
    backdrop: "backdrop-3.jpg",
    genres: [],
    originalLanguage: "en",
    inLibrary: false,
    request: null,
    ...extra,
  };
}

const details = discoverDetails(
  integrationId,
  {
    tagline: "Some nights never end",
    genres: ["Drama", "Thriller"],
    keywords: ["heist", "night train"],
    releaseDate: "2026-05-01",
    runtime: 118,
    certification: "PG-13",
    rating: 7.1,
    votes: 120,
    originalLanguage: "en",
    studios: ["Lantern Pictures"],
    countries: ["US"],
    cast: Array.from({ length: 14 }, (_, index) => ({
      name: `Actor ${index + 1}`,
      role: `Role ${index + 1}`,
      profile: null,
    })),
    crew: [
      { name: "Dana Reyes", role: "Director", profile: null },
      { name: "Sam Okoro", role: "Composer", profile: null },
    ],
  },
  {
    similar: [title("2001", "Midnight Express Line"), title("2002", "The Quiet Job")],
  },
);

async function fixture(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { unhandled, browsed } = await discoverFixture(page);
  await page.route("**/api/v1/title-details?**", (route) => route.fulfill({ json: details }));
  await page.route("**/api/v1/people/**", (route) =>
    route.fulfill({ status: 404, json: { code: "unavailable" } }),
  );
  await page.route("**/api/v1/person-details?**", (route) =>
    route.fulfill({
      json: {
        integrationId,
        name: "Actor 1",
        profile: null,
        biography: "Started on stage before moving to film.",
        birthday: "1980-02-03",
        deathday: null,
        birthplace: "Lisbon, Portugal",
        titles: [title("3001", "Harbor Lights"), title("3002", "Second Act")],
      },
    }),
  );
  return { unhandled, browsed };
}

function card(page: Page, name: string) {
  return page
    .getByRole("region", { name: "Trending", exact: true })
    .getByRole("button", { name: new RegExp(`^${name},`) });
}

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });

test("a Discover title opens with cast, crew, facts, tags and similar titles", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { unhandled } = await fixture(page);
  await page.goto("/discover");
  await card(page, "Nightfall Protocol").click();
  await expect(heading(page, "Nightfall Protocol")).toBeFocused();
  const view = page.getByRole("region", { name: "Nightfall Protocol", exact: true });
  await expect(view).toContainText("Some nights never end");
  await expect(view.getByRole("button", { name: "Dana Reyes", exact: true })).toBeVisible();
  const cast = view.getByRole("region", { name: "Cast", exact: true });
  await expect(cast.getByRole("listitem")).toHaveCount(14);
  const about = view.getByRole("region", { name: "About", exact: true });
  await expect(about).toContainText("Lantern Pictures");
  await expect(about.getByRole("button", { name: "Sam Okoro", exact: true })).toBeVisible();
  await expect(view.getByRole("button", { name: "Request", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("discover-title.png"), fullPage: true });

  await view
    .getByRole("region", { name: "More like this", exact: true })
    .getByRole("button", { name: /^The Quiet Job,/ })
    .click();
  await expect(heading(page, "The Quiet Job")).toBeVisible();
  await page.goBack();
  await expect(heading(page, "Nightfall Protocol")).toBeVisible();
  expect(unhandled).toEqual([]);
});

test("a tag on a Discover title lists more titles with it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { browsed } = await fixture(page);
  await page.goto("/discover");
  await card(page, "Nightfall Protocol").click();
  await page
    .getByRole("list", { name: "Tags", exact: true })
    .getByRole("button", { name: "heist", exact: true })
    .click();
  await expect(page).toHaveURL(/tag=heist/);
  await expect.poll(() => browsed.at(-1)?.get("keyword")).toBe("heist");
});

test("an actor on a Discover title opens their page", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fixture(page);
  await page.goto("/discover");
  await card(page, "Nightfall Protocol").click();
  await page.getByRole("button", { name: "Actor 1 Role 1", exact: true }).click();
  await expect(heading(page, "Actor 1")).toBeVisible();
  await expect(page.getByText("Lisbon, Portugal")).toBeVisible();
  await expect(page.getByRole("region", { name: "Known for", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("person.png"), fullPage: true });
  await page.getByRole("button", { name: /^Harbor Lights,/ }).click();
  await expect(heading(page, "Harbor Lights")).toBeVisible();
});

test("a Discover title holds its place while the details load", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await recordLayoutShifts(page);
  await fixture(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/title-details?**", async (route) => {
    await held;
    await route.fulfill({ json: details });
  });
  await page.goto("/discover");
  await card(page, "Nightfall Protocol").click();
  const request = page.getByRole("button", { name: "Request", exact: true });
  await expect(heading(page, "Nightfall Protocol")).toBeVisible();
  await expect(page.locator(".discover-title[aria-busy=true]")).toBeVisible();
  await forgetLayoutShifts(page);
  release();
  await expect(page.locator(".discover-title[aria-busy=false]")).toBeVisible();
  await expect(request).toBeVisible();
  expect(await layoutShifts(page)).toEqual([]);
});

test("a Discover title that fails to load can be tried again", async ({ page }, testInfo) => {
  await fixture(page);
  let failing = true;
  await page.route("**/api/v1/title-details?**", (route) =>
    failing
      ? route.fulfill({ status: 502, json: { code: "integration_unavailable" } })
      : route.fulfill({ json: details }),
  );
  await page.goto("/discover");
  await card(page, "Nightfall Protocol").click();
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  await expect(retry).toBeVisible();
  await expect(heading(page, "Nightfall Protocol")).toBeVisible();
  await expect(page.getByRole("button", { name: "Request", exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("discover-title-failed.png") });
  failing = false;
  await retry.click();
  await expect(page.getByRole("button", { name: "Request", exact: true })).toBeEnabled();
});

test("right-clicking a Discover card offers what fits the title", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fixture(page);
  await page.goto("/discover");
  const entries = async (name: string) => {
    await card(page, name).click({ button: "right" });
    const menu = page.getByRole("menu", { name: `${name} actions`, exact: true });
    await expect(menu).toBeVisible();
    const labels = await menu.getByRole("menuitem").allTextContents();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    return labels;
  };
  expect(await entries("Nightfall Protocol")).toEqual(["Details", "Request"]);
  expect(await entries("Quiet Hours")).toEqual(["Details", "View requests"]);
  await card(page, "Nightfall Protocol").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Details", exact: true }).click();
  await expect(heading(page, "Nightfall Protocol")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("holding a Discover card opens its menu and the page stays readable", async ({
    page,
  }, testInfo) => {
    await fixture(page);
    await page.goto("/discover");
    const target = card(page, "Nightfall Protocol");
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    const touch = { identifier: 1, clientX: box.x + 40, clientY: box.y + 60 };
    await target.dispatchEvent("pointerdown", {
      pointerType: "touch",
      isPrimary: true,
      button: 0,
      clientX: touch.clientX,
      clientY: touch.clientY,
    });
    const menu = page.getByRole("menu", { name: "Nightfall Protocol actions", exact: true });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: "Details", exact: true }).tap();
    await expect(heading(page, "Nightfall Protocol")).toBeVisible();
    await expect(page.getByRole("region", { name: "Cast", exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: testInfo.outputPath("discover-title-phone.png"),
      fullPage: true,
    });
  });
});
