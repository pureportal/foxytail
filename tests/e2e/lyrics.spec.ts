import { openDockExtras, test, expect, nowPlaying, openScreen } from "./fixtures";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { withMusicLibrary } from "./music-fixture";

test("local timed lyrics follow real audio, seek, queue transitions and reload without executing markup", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await withMusicLibrary(page, "Lyric songs", async (root) => {
    await openScreen(page, "Music");
    const album = page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: "Test Album", exact: true }) });
    await expect(album).toBeVisible();
    await album.getByRole("button", { name: /^Open / }).click();
    await page.getByRole("button", { name: "Play album", exact: true }).click();
    const player = nowPlaying(page, "Synthetic Track");
    await expect
      .poll(
        () => player.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime),
        {
          timeout: 20000,
        },
      )
      .toBeGreaterThan(0);
    await player.locator("audio").evaluate((audio: HTMLAudioElement) => {
      audio.pause();
      audio.currentTime = 0.5;
    });
    await openDockExtras(player);
    await player.getByRole("button", { name: "Lyrics", exact: true }).click();
    const pane = player.getByRole("region", { name: "Lyrics", exact: true });
    await expect(pane.locator('[aria-current="true"]')).toHaveText("Opening verse");
    await player.locator("audio").evaluate((audio: HTMLAudioElement) => {
      audio.currentTime = 2.5;
    });
    await expect(pane.locator('[aria-current="true"]')).toHaveText("Second verse");
    await player.locator("audio").evaluate((audio: HTMLAudioElement) => {
      audio.currentTime = 4.5;
    });
    await expect(pane.locator('[aria-current="true"]')).toHaveText("");
    const file = path.join(root, "track.lrc");
    await writeFile(file, "[00:99]Broken");
    await pane.getByRole("button", { name: "Refresh lyrics", exact: true }).click();
    await expect(pane.getByRole("alert")).toContainText("UTF-8");
    await expect(pane.getByText("No lyrics.", { exact: true })).toHaveCount(0);
    await writeFile(file, "[00:00]Revised verse");
    await pane.getByRole("button", { name: "Refresh lyrics", exact: true }).click();
    await expect(pane.getByRole("alert")).toHaveCount(0);
    await expect(pane.locator('[aria-current="true"]')).toHaveText("Revised verse");
    await writeFile(
      file,
      Array.from({ length: 101 }, (_, index) => {
        const ms = index * 60;
        return `[00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}]Long verse ${index}`;
      }).join("\n"),
    );
    await pane.getByRole("button", { name: "Refresh lyrics", exact: true }).click();
    await expect(pane.getByText("Long verse 100", { exact: true })).toHaveCount(1);
    await player.locator("audio").evaluate((audio: HTMLAudioElement) => {
      audio.currentTime = 6.05;
    });
    await expect(pane.locator('[aria-current="true"]')).toHaveText("Long verse 100");
    await expect
      .poll(() => pane.locator(".lyrics").evaluate((container) => container.scrollTop))
      .toBeGreaterThan(0);
    await player.getByRole("button", { name: "Next track", exact: true }).click();
    const second = nowPlaying(page, "Second Track");
    const plain = second.getByRole("region", { name: "Lyrics", exact: true });
    await expect(plain.getByText("Plain verse", { exact: true })).toBeVisible();
    await expect(plain.getByText("<script>literal</script>", { exact: true })).toBeVisible();
    await expect(plain.locator("script")).toHaveCount(0);
    await expect(plain.locator('[aria-current="true"]')).toHaveCount(0);
    await second.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(second).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Lyrics", exact: true })).toHaveCount(0);
  });
});
