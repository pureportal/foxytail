import { expect, nowPlaying, openScreen, test } from "./fixtures";
import { withMusicLibrary } from "./music-fixture";

async function signIn(page: import("./fixtures").Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
}

test("music keeps playing in a dock while browsing the app", async ({ page }) => {
  await signIn(page);
  await withMusicLibrary(page, "Dock songs", async () => {
    await openScreen(page, "Music");
    const library = page.getByRole("region", { name: "Music library", exact: true });
    await library
      .getByRole("button", { name: /^Open / })
      .first()
      .click();
    await library.getByRole("button", { name: /^Play/ }).first().click();
    const dock = page.getByRole("region", { name: "Now playing", exact: true });
    await expect(dock).toBeVisible();
    await dock.locator("audio").evaluate((audio: HTMLAudioElement) => {
      audio.loop = true;
    });
    await expect
      .poll(() => dock.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime), {
        timeout: 30000,
      })
      .toBeGreaterThan(0.1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.screenshot({ path: "test-results/now-playing-desktop.png" });

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    expect(await dock.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused)).toBe(
      false,
    );
    const dockBox = await dock.boundingBox();
    const viewport = page.viewportSize()!;
    expect(dockBox!.y + dockBox!.height).toBeLessThanOrEqual(viewport.height);

    await dock.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(dock.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    await dock.getByRole("button", { name: "Play", exact: true }).click();
    await expect(dock.getByRole("button", { name: "Pause", exact: true })).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await openScreen(page, "Music");
    await expect(dock.getByRole("combobox", { name: "Sleep timer" })).toBeHidden();
    await dock.getByRole("button", { name: "More player options", exact: true }).click();
    await expect(dock.getByRole("combobox", { name: "Sleep timer" })).toBeVisible();
    await page.screenshot({ path: "test-results/now-playing-phone-open.png" });
    await dock.getByRole("button", { name: "Fewer player options", exact: true }).click();
    await page.screenshot({ path: "test-results/now-playing-phone.png" });
    const navigation = await page.getByRole("navigation", { name: "Main" }).boundingBox();
    const compact = await dock.boundingBox();
    expect(compact!.y + compact!.height).toBeLessThanOrEqual(navigation!.y + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await dock.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(dock).toHaveCount(0);
    await expect(nowPlaying(page, "Synthetic Track")).toHaveCount(0);
  });
});
