import { test, expect, nowPlaying, openScreen } from "./fixtures";
import { withMusicLibrary } from "./music-fixture";

test("a retired session's delayed renewal failure leaves its replacement playing", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  const signedIn = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/auth/login") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await withMusicLibrary(page, "Renewal race songs", async () => {
    await openScreen(page, "Music");
    await page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: "Test Album", exact: true }) })
      .getByRole("button", { name: /^Open / })
      .click();
    await page.getByRole("button", { name: "Play album", exact: true }).click();
    const first = nowPlaying(page, "Synthetic Track");
    await expect
      .poll(() => first.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime))
      .toBeGreaterThan(0);
    await first.locator("audio").evaluate((audio: HTMLAudioElement) => audio.pause());
    let release!: () => void;
    let entered!: () => void;
    let routePath = "";
    const pending = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/playback/sessions/*/renew", async (route) => {
      routePath = new URL(route.request().url()).pathname;
      entered();
      await gate;
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "unavailable" }),
      });
    });
    await page.clock.fastForward(300001);
    await pending;
    const replacement = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/playback/sessions") &&
        response.request().method() === "POST" &&
        response.status() === 200,
    );
    await first.getByRole("button", { name: "Next track", exact: true }).click();
    const { session_id: current } = await (await replacement).json();
    const second = nowPlaying(page, "Second Track");
    await expect
      .poll(() => second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime))
      .toBeGreaterThan(0);
    const failed = page.waitForResponse(
      (response) => new URL(response.url()).pathname === routePath && response.status() === 404,
    );
    release();
    await (await failed).finished();
    await page.clock.runFor(100);
    await expect(second).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect
      .poll(() => second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused))
      .toBe(false);
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/progress") &&
        response.request().method() === "POST" &&
        response.status() === 200,
    );
    await second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.pause());
    await saved;
    await page.unroute("**/api/v1/playback/sessions/*/renew");
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const revoked = await page.request.delete(`/api/v1/playback/sessions/${current}`, {
      headers: { "X-CSRF-Token": identity.csrf },
    });
    expect(revoked.status()).toBe(204);
    const rejected = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/playback/sessions/${current}/renew`) &&
        response.status() === 404,
    );
    await page.clock.fastForward(300001);
    await rejected;
    await expect(second).toHaveCount(0);
    await expect(page.getByRole("alert")).toContainText("This item is unavailable.");
  });
});
