import { randomUUID } from "node:crypto";
import type { Locator } from "@playwright/test";
import {
  test,
  expect,
  openScreen,
  openSettingsPage,
  type Page,
  enterCredentials,
} from "./fixtures";
import { layoutFixture } from "./support/layout-fixture";

async function signIn(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
}

function hold(page: Page, matches: (path: string) => boolean) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  void page.route(
    (url) => matches(url.pathname),
    async (route) => {
      await released;
      await route.continue();
    },
  );
  return release;
}

async function expectCentered(spinner: Locator, pane: Locator) {
  const box = (await spinner.boundingBox())!;
  const content = await pane.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const left = bounds.x + parseFloat(style.paddingLeft);
    const right = bounds.right - parseFloat(style.paddingRight);
    return { center: (left + right) / 2, top: bounds.y };
  });
  expect(Math.abs(box.x + box.width / 2 - content.center)).toBeLessThan(2);
  expect(box.y - content.top).toBeGreaterThan(100);
}

test("requests show a skeleton until the list arrives", async ({ page }) => {
  await signIn(page);
  const release = hold(page, (path) => path === "/api/v1/requests");
  await openScreen(page, "Requests");
  const skeleton = page.locator(".request-skeleton");
  await expect(skeleton).toBeVisible();
  await expect(skeleton.getByRole("status")).toHaveText("Loading requests");
  await expect(skeleton.locator(".request-skeleton-poster")).toHaveCount(4);
  release();
  await expect(skeleton).toHaveCount(0);
  await expect(
    page
      .getByRole("heading", { name: "No requests yet", exact: true })
      .or(page.locator(".request-item").first()),
  ).toBeVisible();
});

test("downloads show a centered spinner until the downloader arrives", async ({ page }) => {
  await signIn(page);
  const release = hold(page, (path) => path === "/api/v1/settings/downloader");
  await openScreen(page, "Downloads");
  const spinner = page.getByRole("status", { name: "Loading downloads", exact: true });
  await expect(spinner).toBeVisible();
  await expectCentered(spinner, page.locator("main"));
  release();
  await expect(spinner).toHaveCount(0);
});

test("settings pages show a spinner until shared settings arrive", async ({ page }) => {
  await signIn(page);
  const release = hold(page, (path) => path === "/api/v1/devices");
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Libraries");
  const spinner = page.getByRole("status", { name: "Loading settings", exact: true });
  await expect(spinner).toBeVisible();
  await expectCentered(spinner, page.getByRole("tabpanel", { name: "Libraries", exact: true }));
  release();
  await expect(spinner).toHaveCount(0);
});

test("a page that could not load can be tried again in place", async ({ page }) => {
  await layoutFixture(page);
  let broken = true;
  await page.route("**/api/v1/settings/storage-balance", (route) =>
    broken ? route.fulfill({ status: 500, json: { code: "internal" } }) : route.fallback(),
  );
  await page.goto("/settings/storage");
  const panel = page.getByRole("tabpanel", { name: "Storage", exact: true });
  const retry = panel.getByRole("button", { name: "Try again", exact: true });
  await expect(retry).toBeVisible();
  await expect(panel.getByRole("status")).toHaveCount(0);
  broken = false;
  await retry.click();
  await expect(panel.getByRole("heading", { name: "Disks", exact: true })).toBeVisible();
});

for (const [screen, list, empty] of [
  ["Movies", "/api/v1/movies", "No movies yet"],
  ["Books", "/api/v1/books", "No books yet"],
  ["Collections", "/api/v1/collections", "No libraries available"],
] as const)
  test(`${screen} that could not load can be tried again`, async ({ page }) => {
    await signIn(page);
    let broken = true;
    await page.route(
      (url) => url.pathname === list,
      (route) =>
        broken ? route.fulfill({ status: 500, json: { code: "internal" } }) : route.fallback(),
    );
    await openScreen(page, screen);
    const retry = page.getByRole("button", { name: "Try again", exact: true });
    const nothing = page.getByRole("heading", { name: empty, exact: true });
    await expect(retry).toBeVisible();
    await expect(nothing).toHaveCount(0);
    broken = false;
    await retry.click();
    await expect(nothing.or(page.locator("main .media-poster").first())).toBeVisible();
    await expect(retry).toHaveCount(0);
  });

test("opening a movie shows a spinner until its details arrive", async ({ page }) => {
  await signIn(page);
  const id = randomUUID();
  const release = hold(page, (path) => path === `/api/v1/movies/${id}`);
  await page.goto(`/movies/${id}`);
  const spinner = page.getByRole("status", { name: "Loading movie", exact: true });
  await expect(spinner).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Movies", exact: true })).toHaveCount(0);
  release();
  await expect(spinner).toHaveCount(0);
  await expect(page).toHaveURL(/\/movies(\?|$)/);
  await expect(page.getByRole("heading", { level: 1, name: "Movies", exact: true })).toBeVisible();
});
