import { test, expect, openScreen } from "./fixtures";
import { withMusicLibrary } from "./music-fixture";

test("music views preserve album selections with keyboard navigation on mobile", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await withMusicLibrary(page, "Music workspace", async () => {
    await openScreen(page, "Music");
    const navigation = page.getByRole("navigation", { name: "Music views", exact: true });
    const library = page.getByRole("region", { name: "Music library", exact: true });
    await expect(navigation.getByRole("button", { name: "Albums", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("region", { name: "Playlists", exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Queue", exact: true })).toHaveCount(0);
    await library
      .getByRole("button", { name: /^Open / })
      .first()
      .click();
    await expect(library.getByRole("heading", { name: "Test Album", exact: true })).toBeVisible();
    await navigation.getByRole("button", { name: "Albums", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(navigation.getByRole("button", { name: "Playlists", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("region", { name: "Playlists", exact: true })).toBeVisible();
    await navigation.getByRole("button", { name: "Queue", exact: true }).click();
    const queue = page.getByRole("region", { name: "Queue", exact: true });
    await expect(queue.getByRole("button", { name: "Refresh queue", exact: true })).toBeEnabled();
    await expect(queue.getByRole("button", { name: "Play queue", exact: true })).toHaveCount(0);
    await expect(queue.getByRole("checkbox", { name: "Shuffle", exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const fonts = await navigation
      .getByRole("button")
      .first()
      .evaluate((button) => ({
        body: getComputedStyle(document.body).fontFamily,
        button: getComputedStyle(button).fontFamily,
      }));
    await info.attach("music-fonts", {
      body: JSON.stringify(fonts),
      contentType: "application/json",
    });
    expect(fonts.button).toBe(fonts.body);
    expect(fonts.body).toContain("sans-serif");
    await page.screenshot({ path: "test-results/music-workspace-mobile.png", fullPage: true });
    await navigation.getByRole("button", { name: "Albums", exact: true }).click();
    await expect(
      library.getByRole("button", { name: "Back to albums", exact: true }),
    ).toBeVisible();
    await expect(library.getByRole("heading", { name: "Test Album", exact: true })).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: "test-results/music-workspace-desktop.png", fullPage: true });
    await expect(library.getByText("2 tracks", { exact: true })).toBeVisible();
    await library
      .getByRole("list", { name: "Genres" })
      .getByRole("button", { name: "Electronic", exact: true })
      .click();
    await expect(
      library
        .getByRole("list", { name: "Genres" })
        .getByRole("button", { name: "Electronic", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await library.getByRole("button", { name: "Open Test Album", exact: true }).click();
    await library.getByRole("button", { name: "2024", exact: true }).click();
    await expect(library.getByRole("button", { name: "Remove year 2024" })).toBeVisible();
    await library.getByRole("button", { name: "Open Test Album", exact: true }).click();
    await library
      .locator(".album-artists")
      .getByRole("button", { name: "Test Artist", exact: true })
      .click();
    await expect(
      library.getByRole("heading", { name: "Albums by Test Artist", exact: true }),
    ).toBeVisible();
    await navigation.getByRole("button", { name: "Tracks", exact: true }).click();
    const tracks = page.getByRole("region", { name: "Tracks", exact: true });
    await expect(tracks).toBeVisible();
    await expect(page.getByRole("region", { name: "Music library", exact: true })).toHaveCount(0);
    await tracks.getByRole("button", { name: "Test Album", exact: true }).first().click();
    await expect(library.getByRole("heading", { name: "Test Album", exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});

test("a long selected playlist name fits the mobile track destination", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const name = "P".repeat(120);
  const response = await page.request.post("/api/v1/music/playlists", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name, definition: { kind: "manual", items: [] } },
  });
  expect(response.status()).toBe(200);
  const { id } = await response.json();
  try {
    await withMusicLibrary(page, "Long playlist music", async () => {
      await openScreen(page, "Music");
      const navigation = page.getByRole("navigation", { name: "Music views", exact: true });
      await navigation.getByRole("button", { name: "Playlists", exact: true }).click();
      await page
        .getByRole("region", { name: "Playlists", exact: true })
        .getByRole("button", { name, exact: true })
        .click();
      await page.getByRole("button", { name: "Add tracks", exact: true }).click();
      const destination = page
        .getByRole("region", { name: "Tracks", exact: true })
        .getByRole("button", { name, exact: true });
      await expect(destination).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await destination.click();
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    });
  } finally {
    const current = await (await page.request.get(`/api/v1/music/playlists/${id}`)).json();
    expect(
      (
        await page.request.delete(`/api/v1/music/playlists/${id}?revision=${current.revision}`, {
          headers: { "X-CSRF-Token": identity.csrf },
        })
      ).status(),
    ).toBe(204);
  }
});
