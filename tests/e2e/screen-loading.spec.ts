import { test, expect, openScreen } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
});

test("a pending screen loads on demand and cannot replace a newer navigation", async ({ page }) => {
  expect(
    await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .some((entry) => /\/assets\/Settings-[^/]+\.js$/.test(entry.name)),
    ),
  ).toBe(false);
  let release!: () => void;
  let requested!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    requested = resolve;
  });
  await page.route(/\/assets\/Settings-[^/]+\.js$/, async (route) => {
    requested();
    await held;
    await route.continue();
  });
  try {
    await openScreen(page, "Settings");
    await started;
    await expect(page.getByRole("status", { name: "Loading", exact: true })).toBeVisible();
    await openScreen(page, "Music");
    await expect(page.getByRole("heading", { name: "Music", exact: true })).toBeVisible();
    const loaded = page.waitForResponse(/\/assets\/Settings-[^/]+\.js$/);
    release();
    expect((await loaded).status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Music", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toHaveCount(0);
    await openScreen(page, "Settings");
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  } finally {
    release();
  }
});

test("a failed screen keeps navigation available and reload restores module loading", async ({
  page,
}) => {
  const movies = /\/assets\/Movies-[^/]+\.js$/;
  await page.route(movies, (route) => route.abort());
  await page.getByRole("button", { name: "Movies", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Could not load this screen.Reload");
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Movies", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reload", exact: true })).toBeVisible();
  await page.unroute(movies);
  await page.getByRole("button", { name: "Reload", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Movies", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/movies$/);
});
