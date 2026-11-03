import { respondToConfirmation, openScreen, nowPlaying } from "./fixtures";
import { test, expect, type Page, type BrowserContext } from "./fixtures";
import { withMusicLibrary } from "./music-fixture";
import type { Identity, Library, Playlist, SmartPlaylistRules } from "@foxytail/contracts";

let cookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];
async function signIn(page: Page) {
  if (cookies.length) await page.context().addCookies(cookies);
  await page.goto("/");
  if (!cookies.length) {
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    cookies = await page.context().cookies();
  }
  return (await (await page.request.get("/api/v1/auth/me")).json()) as Identity;
}

async function libraryId(page: Page, name: string) {
  const libraries: Library[] = await (await page.request.get("/api/v1/libraries")).json();
  return libraries.find((library) => library.name === name)!.id;
}

test("smart rules persist, follow favorites, play real audio and require deletion consent", async ({
  page,
}) => {
  const identity = await signIn(page);
  await withMusicLibrary(page, "Smart music", async () => {
    const library = await libraryId(page, "Smart music");
    await openScreen(page, "Music");
    await page
      .getByRole("navigation", { name: "Music views", exact: true })
      .getByRole("button", { name: "Playlists", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "Playlists", exact: true });
    await panel.getByRole("button", { name: "Create playlist", exact: true }).click();
    const form = page.getByRole("form", { name: "Create playlist", exact: true });
    await form.getByLabel("Playlist name", { exact: true }).fill("Evening rules");
    await form.getByRole("combobox", { name: "Type", exact: true }).selectOption("smart");
    await form
      .getByRole("group", { name: "Rule 1", exact: true })
      .getByLabel("Contains", { exact: true })
      .fill("Track");
    for (const [index, field, value] of [
      [2, "library", library],
      [3, "artist", "Test Artist"],
      [4, "album", "Test Album"],
    ] as const) {
      await form.getByRole("button", { name: "Add rule", exact: true }).click();
      const rule = form.getByRole("group", { name: `Rule ${index}`, exact: true });
      await rule.getByRole("combobox", { name: "Field", exact: true }).selectOption(field);
      if (field === "library")
        await rule.getByRole("combobox", { name: "Library", exact: true }).selectOption(value);
      else await rule.getByLabel("Contains", { exact: true }).fill(value);
    }
    const creation = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/music/playlists" &&
        response.request().method() === "POST",
    );
    await form.getByRole("button", { name: "Create playlist", exact: true }).click();
    const { id } = (await (await creation).json()) as { id: string };
    await expect(panel.getByRole("heading", { name: "Evening rules", exact: true })).toBeVisible();
    const tracks = panel.getByRole("list", { name: "Playlist tracks", exact: true });
    await expect(tracks.getByRole("listitem")).toHaveCount(2);
    await expect(
      panel.getByRole("button", { name: "Remove from playlist", exact: true }),
    ).toHaveCount(0);
    const saved: Playlist = await (await page.request.get(`/api/v1/music/playlists/${id}`)).json();
    expect(saved.kind).toBe("smart");
    expect(saved.rules?.conditions).toHaveLength(4);
    await panel.getByRole("button", { name: "Play playlist", exact: true }).click();
    await expect(nowPlaying(page, "Second Track")).toBeVisible();
    await expect
      .poll(() =>
        page.locator("audio").evaluate((element: HTMLAudioElement) => element.currentTime),
      )
      .toBeGreaterThan(0);
    await page.getByRole("button", { name: "Close player", exact: true }).click();
    await page.reload();
    await openScreen(page, "Music");
    await page
      .getByRole("navigation", { name: "Music views", exact: true })
      .getByRole("button", { name: "Playlists", exact: true })
      .click();
    await panel.getByRole("button", { name: "Evening rules", exact: true }).click();
    await expect(tracks.getByRole("listitem")).toHaveCount(2);
    await panel.getByRole("button", { name: "Edit rules", exact: true }).click();
    const edit = page.getByRole("form", { name: "Edit playlist", exact: true });
    await edit.getByLabel("Playlist name", { exact: true }).fill("Live favorites");
    for (const index of [4, 3, 2])
      await edit.getByRole("button", { name: `Remove rule ${index}`, exact: true }).click();
    await edit
      .getByRole("group", { name: "Rule 1", exact: true })
      .getByRole("combobox", { name: "Field", exact: true })
      .selectOption("favorite");
    await edit.getByRole("button", { name: "Save playlist", exact: true }).click();
    await expect(panel.getByText("No tracks", { exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Play playlist", exact: true })).toBeDisabled();
    const item = saved.items.find((item) => item.title === "Synthetic Track")!;
    expect(
      (
        await page.request.put(`/api/v1/items/${item.id}/favorite`, {
          headers: { "X-CSRF-Token": identity.csrf },
        })
      ).status(),
    ).toBe(204);
    await panel.getByRole("button", { name: "Reload playlist", exact: true }).click();
    await expect(tracks.getByRole("listitem")).toHaveCount(1);
    await expect(tracks.getByText("Synthetic Track", { exact: true })).toBeVisible();
    expect(
      (
        await page.request.delete(`/api/v1/items/${item.id}/favorite`, {
          headers: { "X-CSRF-Token": identity.csrf },
        })
      ).status(),
    ).toBe(204);
    await panel.getByRole("button", { name: "Reload playlist", exact: true }).click();
    await expect(panel.getByText("No tracks", { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Delete playlist", exact: true }).click();
    await respondToConfirmation(page, false);
    await expect(panel.getByRole("heading", { name: "Live favorites", exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Delete playlist", exact: true }).click();
    await respondToConfirmation(page, true);
    await expect(panel.getByRole("heading", { name: "Live favorites", exact: true })).toHaveCount(
      0,
    );
    await expect(panel.getByRole("button", { name: "Live favorites", exact: true })).toHaveCount(0);
  });
});

test("mobile rule editing preserves conflicting input and reloads the accepted revision", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const identity = await signIn(page);
  await withMusicLibrary(page, "Mobile smart music", async () => {
    const library = await libraryId(page, "Mobile smart music");
    const rules: SmartPlaylistRules = {
      mode: "all",
      conditions: [
        { field: "library", id: library },
        { field: "title", contains: "Track" },
      ],
    };
    const created = await page.request.post("/api/v1/music/playlists", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: { name: "Mobile rules", definition: { kind: "smart", rules } },
    });
    expect(created.status()).toBe(200);
    const { id } = await created.json();
    try {
      await openScreen(page, "Music");
      await page
        .getByRole("navigation", { name: "Music views", exact: true })
        .getByRole("button", { name: "Playlists", exact: true })
        .click();
      const panel = page.getByRole("region", { name: "Playlists", exact: true });
      await panel.getByRole("button", { name: "Mobile rules", exact: true }).click();
      await panel.getByRole("button", { name: "Edit rules", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Edit playlist", exact: true });
      const form = dialog.getByRole("form", { name: "Edit playlist", exact: true });
      await form.getByLabel("Playlist name", { exact: true }).fill("My changes");
      await form.getByRole("button", { name: "Add rule", exact: true }).click();
      const year = form.getByRole("group", { name: "Rule 3", exact: true });
      await year.getByRole("combobox", { name: "Field", exact: true }).selectOption("year");
      await year.getByLabel("From year", { exact: true }).fill("2020");
      await year.getByLabel("To year", { exact: true }).fill("2026");
      const accepted: SmartPlaylistRules = {
        mode: "all",
        conditions: [
          { field: "library", id: library },
          { field: "title", contains: "Second" },
        ],
      };
      expect(
        (
          await page.request.put(`/api/v1/music/playlists/${id}`, {
            headers: { "X-CSRF-Token": identity.csrf },
            data: {
              revision: 1,
              name: "Other editor",
              definition: { kind: "smart", rules: accepted },
            },
          })
        ).status(),
      ).toBe(204);
      await form.getByRole("button", { name: "Save playlist", exact: true }).click();
      await expect(page.getByRole("alert")).toContainText("The playlist changed");
      await expect(form.getByLabel("Playlist name", { exact: true })).toHaveValue("My changes");
      await expect(year.getByLabel("From year", { exact: true })).toHaveValue("2020");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: "test-results/smart-playlists-mobile.png" });
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await dialog.getByRole("button", { name: "Discard changes", exact: true }).click();
      await panel.getByRole("button", { name: "Reload playlist", exact: true }).click();
      await expect(panel.getByRole("heading", { name: "Other editor", exact: true })).toBeVisible();
      await panel.getByRole("button", { name: "Edit rules", exact: true }).click();
      await expect(form.getByLabel("Playlist name", { exact: true })).toHaveValue("Other editor");
      await expect(
        form
          .getByRole("group", { name: "Rule 2", exact: true })
          .getByLabel("Contains", { exact: true }),
      ).toHaveValue("Second");
      await form.getByLabel("Playlist name", { exact: true }).fill("Accepted edit");
      await form.getByRole("button", { name: "Save playlist", exact: true }).click();
      await expect(
        panel.getByRole("heading", { name: "Accepted edit", exact: true }),
      ).toBeVisible();
      const saved: Playlist = await (
        await page.request.get(`/api/v1/music/playlists/${id}`)
      ).json();
      expect(saved.revision).toBe(3);
      expect(saved.items.map((item) => item.title)).toEqual(["Second Track"]);
    } finally {
      const current: Playlist = await (
        await page.request.get(`/api/v1/music/playlists/${id}`)
      ).json();
      expect(
        (
          await page.request.delete(`/api/v1/music/playlists/${id}?revision=${current.revision}`, {
            headers: { "X-CSRF-Token": identity.csrf },
          })
        ).status(),
      ).toBe(204);
    }
  });
});

test("a late smart playlist response cannot restore another profile's tracks", async ({ page }) => {
  const identity = await signIn(page);
  await withMusicLibrary(page, "Profile smart music", async () => {
    const library = await libraryId(page, "Profile smart music");
    const created = await page.request.post("/api/v1/music/playlists", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: {
        name: "Parent smart selection",
        definition: {
          kind: "smart",
          rules: { mode: "all", conditions: [{ field: "library", id: library }] },
        },
      },
    });
    expect(created.status()).toBe(200);
    const { id } = await created.json();
    const profile = await page.request.post("/api/v1/profiles", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: { name: "Playlist child", adult: false },
    });
    expect(profile.status()).toBe(200);
    const child: { id: string } = await profile.json();
    let release!: () => void;
    let received!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = new Promise<void>((resolve) => {
      received = resolve;
    });
    await openScreen(page, "Music");
    await page
      .getByRole("navigation", { name: "Music views", exact: true })
      .getByRole("button", { name: "Playlists", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "Playlists", exact: true });
    await page.route(`**/api/v1/music/playlists/${id}`, async (route) => {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      const playlist: Playlist = await response.json();
      expect(playlist.name).toBe("Parent smart selection");
      expect(playlist.items).toHaveLength(2);
      received();
      await held;
      await route.fulfill({ response });
    });
    try {
      await panel.getByRole("button", { name: "Parent smart selection", exact: true }).click();
      await pending;
      await openScreen(page, "Settings");
      const chooser = page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "Profiles", exact: true }) })
        .getByRole("combobox", { name: "Profile", exact: true });
      await chooser.selectOption(child.id);
      await expect(chooser).toHaveValue(child.id);
      const current: Identity = await (await page.request.get("/api/v1/auth/me")).json();
      expect(current.profile_id).toBe(child.id);
      expect(current.admin).toBe(false);
    } finally {
      release();
      await page.unrouteAll({ behavior: "wait" });
      cookies = [];
    }
    await openScreen(page, "Music");
    await page
      .getByRole("navigation", { name: "Music views", exact: true })
      .getByRole("button", { name: "Playlists", exact: true })
      .click();
    await expect(
      panel.getByRole("button", { name: "Parent smart selection", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Synthetic Track", exact: true })).toHaveCount(
      0,
    );
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});
