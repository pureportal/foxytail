import {
  enterCredentials,
  expect,
  nowPlaying,
  openScreen,
  respondToConfirmation,
  test,
} from "./fixtures";
import { withMusicLibrary } from "./music-fixture";

test("an album becomes a playlist that is reordered, renamed, played and deleted from menus", async ({
  page,
}) => {
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await withMusicLibrary(page, "Playlist menus", async () => {
    await openScreen(page, "Music");
    const navigation = page.getByRole("navigation", { name: "Music views", exact: true });
    await page
      .getByRole("region", { name: "Music library", exact: true })
      .getByRole("button", { name: "Open Test Album", exact: true })
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Add to playlist", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "Add to playlist", exact: true });
    await picker.getByLabel("Playlist name", { exact: true }).fill("Road trip");
    await page.screenshot({ path: "test-results/playlist-picker.png" });
    await picker.getByRole("button", { name: "Create", exact: true }).click();
    await expect(picker).toHaveCount(0);

    await navigation.getByRole("button", { name: "Playlists", exact: true }).click();
    const playlists = page.getByRole("region", { name: "Playlists", exact: true });
    const card = playlists.getByRole("button", { name: "Road trip", exact: true });
    await card.click();
    const rows = playlists
      .getByRole("list", { name: "Playlist tracks", exact: true })
      .getByRole("listitem");
    await expect(rows).toHaveCount(2);
    const titles = await rows.getByRole("heading").allTextContents();
    await rows.first().click({ button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText([
      "Play",
      "Play next",
      "Add to queue",
      "Add to playlist",
      "Go to album",
      "Move up",
      "Move down",
      "Remove from playlist",
    ]);
    await expect(menu.getByRole("menuitem", { name: "Move up", exact: true })).toBeDisabled();
    await menu.getByRole("menuitem", { name: "Move down", exact: true }).click();
    await expect(rows.getByRole("heading")).toHaveText(titles.toReversed());
    await playlists.getByRole("button", { name: "Rename", exact: true }).click();
    const form = page.getByRole("form", { name: "Edit playlist", exact: true });
    await form.getByLabel("Playlist name", { exact: true }).fill("Night drive");
    await form.getByRole("button", { name: "Save playlist", exact: true }).click();
    await expect(
      playlists.getByRole("heading", { name: "Night drive", exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: "test-results/playlist-detail.png" });

    await rows
      .first()
      .getByRole("button", { name: /^More for / })
      .click();
    await menu.getByRole("menuitem", { name: "Remove from playlist", exact: true }).click();
    await expect(rows.getByRole("heading")).toHaveText([titles[0]!]);
    await navigation.getByRole("button", { name: "Tracks", exact: true }).click();
    const track = page
      .getByRole("region", { name: "Tracks", exact: true })
      .getByRole("listitem")
      .filter({ hasText: titles[1]! });
    await track.click({ button: "right" });
    await menu.getByRole("menuitem", { name: "Add to playlist", exact: true }).click();
    await picker.getByRole("button", { name: "Night drive", exact: true }).click();
    await expect(picker).toHaveCount(0);
    await navigation.getByRole("button", { name: "Playlists", exact: true }).click();
    await expect(rows.getByRole("heading")).toHaveText(titles);

    await playlists.getByRole("button", { name: "Back to playlists", exact: true }).click();
    const renamed = playlists.getByRole("button", { name: "Night drive", exact: true });
    await renamed.click({ button: "right" });
    await menu.getByRole("menuitem", { name: "Play", exact: true }).click();
    await expect(nowPlaying(page, titles[0]!)).toBeVisible();
    await page.getByRole("button", { name: "Close player", exact: true }).click();
    await renamed.click({ button: "right" });
    await expect(menu.getByRole("menuitem")).toHaveText(["Play", "Open", "Delete playlist"]);
    await menu.getByRole("menuitem", { name: "Delete playlist", exact: true }).click();
    await respondToConfirmation(page, true);
    await expect(renamed).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});
