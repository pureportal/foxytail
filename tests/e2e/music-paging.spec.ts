import { expect, test, nowPlaying, openScreen } from "./fixtures";
import { createMusicCatalog, removeMusicCatalog } from "../fixtures/music-catalog";

test("music tracks reach later catalog pages, join playlists and play actual audio", async ({
  page,
}) => {
  test.setTimeout(180000);
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  const login = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/auth/login") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await login).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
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
    await page.getByRole("button", { name: "More tracks", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Window Track 054", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "More tracks", exact: true })).toHaveCount(0);
    await navigation.getByRole("button", { name: "Playlists", exact: true }).click();
    const panel = page.getByRole("region", { name: "Playlists", exact: true });
    await panel.getByRole("button", { name: "Create playlist", exact: true }).click();
    const form = page.getByRole("form", { name: "Create playlist", exact: true });
    await form.getByLabel("Playlist name", { exact: true }).fill("Paged tracks");
    const creation = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/music/playlists" &&
        response.request().method() === "POST",
    );
    await form.getByRole("button", { name: "Create playlist", exact: true }).click();
    playlistId = ((await (await creation).json()) as { id: string }).id;
    await panel.getByRole("button", { name: "Add tracks", exact: true }).click();
    await page.getByRole("button", { name: "More tracks", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Window Track 054", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "More tracks", exact: true })).toHaveCount(0);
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
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await removeMusicCatalog(schema, fixture.libraryId, playlistId ? [playlistId] : []);
  }
});
