import { test, expect, changeServer, openScreen } from "./fixtures";
import { randomUUID } from "node:crypto";
import type { Identity } from "@foxytail/contracts";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

test("navigation supports keyboard use, retains the session and fits narrow screens", async ({
  page,
}, testInfo) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid navigation test schema");
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const initialResponse = await page.request.get("/api/v1/auth/me");
  expect(initialResponse.status()).toBe(200);
  const identity: Identity = await initialResponse.json();
  const root = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, `navigation-${randomUUID()}`);
  await mkdir(root);
  await copyFile(
    path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "movies", "Synthetic Movie.mp4"),
    path.join(root, "Navigation Movie.mp4"),
  );
  await writeFile(
    path.join(root, "Navigation Movie.nfo"),
    "<movie><title>Navigation Movie</title></movie>",
  );
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Navigation films", folders: [{ kind: "movie", path: root }] },
  });
  expect(created.status()).toBe(200);
  const library = (await created.json()).id;
  try {
    await expect
      .poll(
        async () => {
          const response = await page.request.get(`/api/v1/items?library_id=${library}`);
          expect(response.status()).toBe(200);
          return (await response.json()).items.some(
            (item: { title: string }) => item.title === "Navigation Movie",
          );
        },
        { timeout: 20000 },
      )
      .toBeTruthy();
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByRole("combobox", { name: "Library", exact: true }).selectOption(library);
    await expect(
      page.getByRole("heading", { name: "Navigation Movie", exact: true }),
    ).toBeVisible();
    const watched = page.getByRole("checkbox", { name: "Navigation Movie watched", exact: true });
    const card = page.locator("article").filter({ has: watched });
    await expect(watched).not.toBeChecked();
    let rejectWrite!: () => void;
    const heldWrite = new Promise<void>((resolve) => {
      rejectWrite = resolve;
    });
    await page.route("**/api/v1/items/*/watched", async (route) => {
      await heldWrite;
      await route.abort("failed");
    });
    try {
      await card.hover();
      await watched.check();
      await expect(watched).toBeChecked();
      await expect(watched).toBeDisabled();
      rejectWrite();
      await expect(watched).toBeEnabled();
      await expect(watched).not.toBeChecked();
      await expect(page.getByRole("alert")).toBeVisible();
    } finally {
      rejectWrite();
      await page.unroute("**/api/v1/items/*/watched");
    }
    await page.getByRole("button", { name: "Dismiss error", exact: true }).click();
    const saved = page.waitForResponse(
      (response) =>
        response.url().includes("/items/") &&
        response.url().endsWith("/watched") &&
        response.request().method() === "PUT",
    );
    await card.hover();
    await watched.check();
    expect((await saved).ok()).toBeTruthy();
    await expect(watched).toBeEnabled();
    await expect(watched).toBeChecked();
    const marker = randomUUID();
    await page.evaluate((marker) => {
      (window as unknown as { navigationMarker: string }).navigationMarker = marker;
    }, marker);
    const navigation = page.getByRole("navigation", { name: "Main", exact: true });
    const requests = navigation.getByRole("button", { name: "Requests", exact: true });
    await requests.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Requests", exact: true })).toBeVisible();
    await expect(requests).toHaveAttribute("aria-current", "page");
    await page.getByRole("link", { name: "Foxytail", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    expect(
      await page.evaluate(
        () => (window as unknown as { navigationMarker: string }).navigationMarker,
      ),
    ).toBe(marker);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await openScreen(page, "Settings");
      await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeInViewport();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
        .toBeTruthy();
      await navigation.getByRole("button", { name: "Library", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeInViewport();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
        .toBeTruthy();
    }
    await expect(page.locator(".app-content .page-transition")).toHaveCSS("opacity", "1");
    await page.screenshot({ path: testInfo.outputPath("navigation-320.png") });
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(navigation).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath("navigation-desktop.png") });
    await changeServer(page);
    await expect(navigation).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Connect to server", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(navigation.getByRole("button", { name: "Settings", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const restoredResponse = await page.request.get("/api/v1/auth/me");
    expect(restoredResponse.status()).toBe(200);
    const restored: Identity = await restoredResponse.json();
    expect(restored.session_id).toBe(identity.session_id);
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    const database = new pg.Client({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
    });
    await database.connect();
    try {
      await database.query(`DELETE FROM "${schema}".jobs WHERE payload->>'library_id'=$1`, [
        library,
      ]);
      await database.query(`DELETE FROM "${schema}".libraries WHERE id=$1`, [library]);
    } finally {
      await database.end();
    }
  }
});
