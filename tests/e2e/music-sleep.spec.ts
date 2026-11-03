import { openDockExtras, test, expect, nowPlaying, openScreen } from "./fixtures";
import { withMusicLibrary } from "./music-fixture";

test("sleep timer follows real music queues, pauses once and retires cancelled and closed deadlines", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await withMusicLibrary(page, "Sleep timer songs", async () => {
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
    await openDockExtras(first);
    await first.getByRole("combobox", { name: "Sleep timer", exact: true }).selectOption("1");
    await expect(first.getByLabel("Time until pause")).toHaveText("1:00");
    await page.clock.fastForward(30000);
    await expect(first.getByLabel("Time until pause")).toHaveText("0:30");
    await first.getByRole("button", { name: "Next track", exact: true }).click();
    const second = nowPlaying(page, "Second Track");
    await expect
      .poll(() => second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime))
      .toBeGreaterThan(0);
    await expect(second.getByRole("combobox", { name: "Sleep timer", exact: true })).toHaveValue(
      "1",
    );
    await page.clock.fastForward(31000);
    await expect
      .poll(() => second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused))
      .toBe(true);
    await expect(second.getByRole("combobox", { name: "Sleep timer", exact: true })).toHaveValue(
      "0",
    );
    await expect(second.getByLabel("Time until pause")).toHaveCount(0);
    await second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.play());
    await page.clock.fastForward(10000);
    await expect
      .poll(() => second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused))
      .toBe(false);
    await second.getByRole("combobox", { name: "Sleep timer", exact: true }).selectOption("1");
    await page.clock.fastForward(30000);
    await second.getByRole("combobox", { name: "Sleep timer", exact: true }).selectOption("5");
    await page.clock.fastForward(31000);
    await expect
      .poll(() => second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused))
      .toBe(false);
    await second.getByRole("combobox", { name: "Sleep timer", exact: true }).selectOption("0");
    await page.clock.fastForward(300000);
    await expect
      .poll(() => second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused))
      .toBe(false);
    await second.getByRole("button", { name: "Previous track", exact: true }).click();
    await expect
      .poll(() => first.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime))
      .toBeGreaterThan(0);
    await first.getByRole("combobox", { name: "Sleep timer", exact: true }).selectOption("1");
    let release!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/music/queue/navigate", async (route) => {
      entered();
      await gate;
      await route.continue();
    });
    await first.getByRole("button", { name: "Next track", exact: true }).click();
    await waiting;
    await page.clock.fastForward(61000);
    release();
    await expect(second).toBeVisible();
    await expect
      .poll(() => second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.readyState))
      .toBeGreaterThan(1);
    await expect
      .poll(() => second.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused))
      .toBe(true);
    await expect(second.getByRole("combobox", { name: "Sleep timer", exact: true })).toHaveValue(
      "0",
    );
    await page.unroute("**/api/v1/music/queue/navigate");
    await second.getByRole("combobox", { name: "Sleep timer", exact: true }).selectOption("1");
    await second.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(second).toHaveCount(0);
    await page.getByRole("button", { name: "Play album", exact: true }).click();
    await expect(first.getByRole("combobox", { name: "Sleep timer", exact: true })).toHaveValue(
      "0",
    );
    await page.clock.fastForward(61000);
    await expect
      .poll(() => first.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused))
      .toBe(false);
    await first.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(first).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});
