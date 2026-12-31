import type { Download, FollowedSeries, MediaRequest } from "@foxytail/contracts";
import { expect, test, type Page } from "./fixtures";
import { discoverDetails } from "./support/discover-details";
import { discoverFixture } from "./support/discover-fixture";

const integrationId = "2a7d0c4e-5b1f-4e3a-9c8d-7e6f5a4b3c21";

const request = (change: Partial<MediaRequest>): MediaRequest => ({
  id: "awaiting",
  kind: "movie",
  title: "Quiet Harbor",
  provider: "tmdb:movie",
  externalId: "603",
  year: 2024,
  poster: "poster-1.jpg",
  status: "awaiting_approval",
  scope: { type: "title" },
  automatic: false,
  automaticAcquisition: false,
  protected: false,
  submissionPending: false,
  createdAt: "2026-12-01T12:00:00Z",
  updatedAt: "2026-12-01T12:00:00Z",
  ...change,
});

const requests = [
  request({}),
  request({ id: "downloading", externalId: "604", title: "Night Ferry", status: "downloading" }),
];

const download: Download = {
  acquisitionId: "acquisition",
  downloadId: "download",
  requestId: "downloading",
  title: "Night Ferry",
  status: "Downloading",
  percentage: 40,
  size: 4_000_000_000,
  downloaded: 1_600_000_000,
  speed: 12_000_000,
  stale: false,
};

const followed: FollowedSeries = { tmdbId: "1399", title: "Long Winter", poster: "poster-2.jpg" };

async function fixture(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { unhandled } = await discoverFixture(page);
  const answers: Record<string, unknown> = {
    "/requests": { items: requests, nextCursor: null },
    "/downloads": { queue: [download], history: [], submissions: [] },
    "/followed-series": { items: [followed], nextCursor: null },
    "/title-details": discoverDetails(integrationId, { runtime: 118 }),
  };
  await page.route("**/api/v1/**", async (route) => {
    const answer = answers[new URL(route.request().url()).pathname.replace("/api/v1", "")];
    if (answer && route.request().method() === "GET") await route.fulfill({ json: answer });
    else await route.fallback();
  });
  return unhandled;
}

const entries = (page: Page, name: string) =>
  page.getByRole("menu", { name, exact: true }).getByRole("menuitem").allTextContents();

test("a request opens the full title and offers its commands on right click", async ({ page }) => {
  const unhandled = await fixture(page);
  await page.goto("/requests");
  const title = page.getByRole("button", { name: "Quiet Harbor (2024)", exact: true });
  await title.click({ button: "right" });
  expect(await entries(page, "Quiet Harbor actions")).toEqual([
    "Details",
    "Approve",
    "Reject",
    "Cancel request",
  ]);
  await expect(page.getByRole("menu").getByRole("separator")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await title.click();
  await expect(page.getByRole("heading", { name: "Quiet Harbor", level: 1 })).toBeVisible();
  await page.goBack();
  await expect(title).toBeVisible();
  expect(unhandled).toEqual([]);
});

test("a download opens its title and is controlled from the menu", async ({ page }) => {
  await fixture(page);
  const controls: unknown[] = [];
  await page.route("**/api/v1/downloads/control", async (route) => {
    controls.push(route.request().postDataJSON());
    await route.fulfill({ json: {} });
  });
  await page.goto("/downloads");
  const poster = page.getByRole("button", { name: "Details for Night Ferry", exact: true });
  await poster.click({ button: "right" });
  expect(await entries(page, "Night Ferry actions")).toEqual([
    "Details",
    "Pause download",
    "Cancel download",
  ]);
  await page.getByRole("menuitem", { name: "Pause download", exact: true }).click();
  await expect.poll(() => controls).toEqual([{ action: "pause", downloadId: "download" }]);
  await poster.click();
  await expect(page.getByRole("heading", { name: "Night Ferry", level: 1 })).toBeVisible();
});

test("a followed series outside the library opens its full details", async ({ page }) => {
  await fixture(page);
  await page.goto("/coming-up");
  const series = page.getByRole("button", { name: "Long Winter", exact: true });
  await series.click({ button: "right" });
  expect(await entries(page, "Long Winter actions")).toEqual(["Details", "Unfollow"]);
  await page.keyboard.press("Escape");
  await series.click();
  await expect(page.getByRole("heading", { name: "Long Winter", level: 1 })).toBeVisible();
});

test.describe("with touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test("holding a request opens its menu without opening the title", async ({ page }) => {
    await fixture(page);
    await page.goto("/requests");
    const title = page.getByRole("button", { name: "Quiet Harbor (2024)", exact: true });
    const box = (await title.boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    await expect(page.getByRole("menu", { name: "Quiet Harbor actions" })).toBeVisible();
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.getByRole("menu", { name: "Quiet Harbor actions" })).toBeVisible();
    await expect(page).toHaveURL(/\/requests$/);
  });
});
