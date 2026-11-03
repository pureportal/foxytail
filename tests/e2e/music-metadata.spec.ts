import { test, expect, openScreen } from "./fixtures";
import { withMusicLibrary } from "./music-fixture";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

test("artist and album edits retain drafts, survive scanning and restore current source fields", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await withMusicLibrary(page, "Music metadata", async (root) => {
    const original = createHash("sha256")
      .update(await readFile(path.join(root, "track.flac")))
      .digest("hex");
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    const libraries = await (await page.request.get("/api/v1/libraries")).json();
    const libraryId = libraries.find(
      (library: { name: string }) => library.name === "Music metadata",
    ).id;
    const artists = await (
      await page.request.get(`/api/v1/music/artists?library_id=${libraryId}`)
    ).json();
    const artist = artists.items[0];
    const artistRoute = `/api/v1/music/metadata/artist/${artist.id}`;
    await openScreen(page, "Music");
    const library = page.getByRole("region", { name: "Music library", exact: true });
    const editArtist = library.getByRole("button", {
      name: `Edit artist ${artist.name}`,
      exact: true,
    });
    await editArtist.click();
    let editor = page.getByRole("dialog", { name: "Edit artist", exact: true });
    await editor.getByLabel("Name", { exact: true }).fill("Unfinished artist");
    expect(
      (
        await page.request.put(artistRoute, {
          headers,
          data: { revision: 0, overrides: { name: "Concurrent artist" } },
        })
      ).status(),
    ).toBe(200);
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor.getByRole("alert")).toHaveText(
      "This entry changed. Reload it before saving.",
    );
    await expect(editor.getByLabel("Name", { exact: true })).toHaveValue("Unfinished artist");
    await editor.getByRole("button", { name: "Discard edits and reload", exact: true }).click();
    await expect(editor.getByLabel("Name", { exact: true })).toHaveValue("Concurrent artist");
    await editor.getByLabel("Name", { exact: true }).fill("Canonical artist");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await editor.getByRole("button", { name: "Close", exact: true }).click();
    await expect(
      library.getByRole("button", { name: "Canonical artist", exact: true }),
    ).toBeVisible();

    await library
      .getByRole("button", { name: /^Open / })
      .first()
      .click();
    const releases = await (
      await page.request.get(`/api/v1/music/releases?library_id=${libraryId}`)
    ).json();
    const release = releases.items[0];
    const releaseRoute = `/api/v1/music/metadata/release/${release.id}`;
    await library.getByRole("button", { name: "Edit", exact: true }).click();
    editor = page.getByRole("dialog", { name: "Edit album", exact: true });
    await editor.getByLabel("Title", { exact: true }).fill("");
    await expect(editor.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await editor.getByLabel("Title", { exact: true }).fill("Corrected album");
    await editor.getByLabel("Year", { exact: true }).fill("10000");
    await expect(editor.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await editor.getByLabel("Year", { exact: true }).fill("1999");
    await editor.getByLabel("Label", { exact: true }).fill("Edited label");
    await editor.getByLabel("Catalog number", { exact: true }).fill("CAT-42");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await editor.getByRole("button", { name: "Close", exact: true }).click();
    await expect(
      library.getByRole("heading", { name: "Corrected album", exact: true }),
    ).toBeVisible();
    const rescanned = await page.request.post(`/api/v1/libraries/${libraryId}/scan`, { headers });
    expect(rescanned.status()).toBe(200);
    const scanJob = (await rescanned.json()).job_id;
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`/api/v1/jobs`)).json()).find(
            (entry: { id: string }) => entry.id === scanJob,
          )?.state,
      )
      .toBe("done");
    const saved = await (await page.request.get(releaseRoute)).json();
    expect(saved.fields).toMatchObject({
      title: "Corrected album",
      year: 1999,
      label: "Edited label",
      catalog_number: "CAT-42",
    });
    const tracks = await (
      await page.request.get(`/api/v1/music/releases/${release.id}/tracks`)
    ).json();
    for (const { item } of tracks.items) {
      expect(
        (
          await page.request.patch(`/api/v1/items/${item.id}`, {
            headers,
            data: {
              title: item.title,
              metadata: { ...item.metadata, label: "Current source label" },
              locked_fields: [],
            },
          })
        ).status(),
      ).toBe(204);
    }
    await library.getByRole("button", { name: "Edit", exact: true }).click();
    editor = page.getByRole("dialog", { name: "Edit album", exact: true });
    await expect(editor.getByLabel("Label", { exact: true })).toHaveValue("Edited label");
    await editor.getByRole("button", { name: "Use source label", exact: true }).click();
    await expect(editor.getByLabel("Label", { exact: true })).toHaveValue("Current source label");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await editor.getByRole("button", { name: "History", exact: true }).click();
    const history = editor.getByRole("region", { name: "Edit history", exact: true });
    await expect(history.getByRole("button", { name: /^Undo edit / })).toHaveCount(2);
    expect(await editor.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    await page.screenshot({ path: "test-results/music-metadata-mobile.png" });
    await history
      .getByRole("button", { name: /^Undo edit / })
      .last()
      .click();
    await expect(editor.getByLabel("Title", { exact: true })).toHaveValue(release.title);
    await expect(editor.getByLabel("Label", { exact: true })).toHaveValue("Current source label");
    await editor.getByRole("button", { name: "Close", exact: true }).click();
    await expect(library.getByRole("heading", { name: release.title, exact: true })).toBeVisible();
    expect(
      createHash("sha256")
        .update(await readFile(path.join(root, "track.flac")))
        .digest("hex"),
    ).toBe(original);
    await info.attach("music-metadata-preserved-original", {
      body: JSON.stringify({ original, releaseId: release.id, artistId: artist.id }),
      contentType: "application/json",
    });
  });
});
