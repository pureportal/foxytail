import { expect, test, nowPlaying, openScreen, enterCredentials, scrollToEnd } from "./fixtures";
import { createMusicCatalog, removeMusicCatalog } from "../fixtures/music-catalog";

test("music tracks reach later catalog pages, join playlists and play actual audio", async ({
  page,
}) => {
  test.setTimeout(180000);
  await page.goto("/");
  await enterCredentials(page);
  const login = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/password/sign-in") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await login).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/me")).json();
  const api = async <T>(route: string, method = "GET", body?: unknown): Promise<T> => {
    const response = await page.request.fetch(route, {
      method,
      headers: { "X-CSRF-Token": identity.csrf },
      ...(body === undefined ? {} : { data: body }),
    });
    expect(response.ok()).toBe(true);
    return (response.status() === 204 ? undefined : await response.json()) as T;
  };
  const schema = process.env.MEDIA_DB_SCHEMA!;
  const fixture = await createMusicCatalog(schema, api, 55);
  let playlistId: string | undefined;
  try {
    await openScreen(page, "Music");
    const navigation = page.getByRole("navigation", { name: "Music views", exact: true });
    await navigation.getByRole("button", { name: "Tracks", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Window Track 049", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Window Track 054", exact: true })).toHaveCount(
      0,
    );
    await scrollToEnd(page);
    await expect(
      page.getByRole("heading", { name: "Window Track 054", exact: true }),
    ).toBeVisible();
    await navigation.getByRole("button", { name: "Playlists", exact: true }).click();
    const panel = page.getByRole("region", { name: "Playlists", exact: true });
    await panel.getByRole("button", { name: "Create playlist", exact: true }).click();
    const form = page.getByRole("form", { name: "Create playlist", exact: true });
    await form.getByLabel("Playlist name", { exact: true }).fill("Paged tracks");
    const creation = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/playlists" &&
        response.request().method() === "POST",
    );
    await form.getByRole("button", { name: "Create playlist", exact: true }).click();
    playlistId = ((await (await creation).json()) as { id: string }).id;
    await panel.getByRole("button", { name: "Add tracks", exact: true }).click();
    await scrollToEnd(page);
    await expect(
      page.getByRole("heading", { name: "Window Track 054", exact: true }),
    ).toBeVisible();
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: "Window Track 054", exact: true }) });
    await row.getByRole("button", { name: "Add to playlist", exact: true }).click();
    await expect(row.getByRole("button", { name: "Add to playlist", exact: true })).toBeDisabled();
    await navigation.getByRole("button", { name: "Playlists", exact: true }).click();
    await expect(
      page.getByRole("list", { name: "Playlist tracks", exact: true }).getByRole("listitem"),
    ).toHaveText([/Window Track 054/]);
    await navigation.getByRole("button", { name: "Tracks", exact: true }).click();
    await row.getByRole("button", { name: "Play Window Track 054", exact: true }).click();
    const player = nowPlaying(page, "Window Track 054");
    await expect
      .poll(
        () => player.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime),
        { timeout: 20000 },
      )
      .toBeGreaterThan(0);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(player).toHaveCount(0);
    await navigation.getByRole("button", { name: "Albums", exact: true }).click();
    await scrollToEnd(page);
    const album = page.getByRole("button", { name: "Open Window Album 054", exact: true });
    await album.scrollIntoViewIfNeeded();
    const position = await page.evaluate(() => Math.round(window.scrollY));
    expect(position).toBeGreaterThan(300);
    await album.click();
    await expect(
      page.getByRole("heading", { name: "Window Album 054", exact: true, level: 2 }),
    ).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.getByRole("button", { name: "Back to albums", exact: true }).click();
    await expect(album).toBeFocused();
    expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(position);
    await album.click();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Window Album 054", exact: true, level: 2 }),
    ).toBeVisible();
    await page.goBack();
    await expect(
      page.getByRole("button", { name: "Open Window Album 000", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await removeMusicCatalog(schema, fixture.libraryId, playlistId ? [playlistId] : []);
  }
});
