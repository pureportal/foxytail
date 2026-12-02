import { respondToConfirmation, openScreen } from "./fixtures";
import { test, expect, type Page, addCollectionItems, createCollection } from "./fixtures";
import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
import { removeTestLibraries } from "./support/library-cleanup";
import { sectionFolder } from "../support/library-sections";

function savedLibrary(page: Page) {
  return page.getByRole("region", { name: "Saved library" });
}

test("saved canonical series and music releases open their actual catalog views", async ({
  page,
}) => {
  const identity = await login(page);
  const libraries: string[] = [];
  try {
    for (const [kind, folder, name, files] of [
      [
        "series",
        "series",
        "Saved shows",
        ["tvshow.nfo", "Combined.mp4", "Combined.nfo", "Third.mp4", "Third.nfo"],
      ],
      ["music", "music", "Saved albums", ["track.flac", "second.flac"]],
    ] as const) {
      const root = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, `collection-${kind}`);
      const section = sectionFolder(root, kind);
      await mkdir(section, { recursive: true });
      for (const file of files)
        await copyFile(
          path.resolve("data", process.env.MEDIA_DB_SCHEMA!, folder, file),
          path.join(section, file),
        );
      const response = await page.request.post("/api/v1/libraries", {
        headers: { "X-CSRF-Token": identity.csrf },
        data: { name, roots: [{ folder: root }] },
      });
      expect(response.status()).toBe(200);
      const library = await response.json();
      libraries.push(library.id);
      await expect
        .poll(
          async () =>
            (
              await (
                await page.request.get(
                  `/api/v1/collections/choices?library_id=${library.id}&kind=${kind}`,
                )
              ).json()
            ).items.some(
              (choice: { target: { type: string } }) =>
                choice.target.type === (kind === "series" ? "series" : "release"),
            ),
          { timeout: 30000 },
        )
        .toBe(true);
      await openScreen(page, "Collections");
      const saved = savedLibrary(page);
      await createCollection(page, name, library.id);
      const title = kind === "series" ? "Synthetic Series" : "Test Album (2024)";
      await addCollectionItems(page, [title]);
      await saved
        .getByRole("list", { name: "Collection entries" })
        .getByRole("button", { name: title, exact: true })
        .click();
      const catalog = page.getByRole("region", {
        name: kind === "series" ? "Series library" : "Music library",
      });
      await expect(
        catalog.getByRole("heading", {
          name: kind === "series" ? "Synthetic Series" : "Test Album",
          exact: true,
        }),
      ).toBeVisible();
      if (kind === "series")
        await expect(
          catalog.getByRole("list", { name: "Episodes", exact: true }).getByRole("listitem"),
        ).toHaveCount(3);
      else
        await expect(
          catalog.getByRole("button", { name: "Play album", exact: true }),
        ).toBeEnabled();
    }
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await removeTestLibraries(libraries);
  }
});

async function login(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  return (await page.request.get("/api/v1/auth/me")).json();
}
test("collections edit ordered entries, resume actual playback, and persist watchlists", async ({
  page,
}) => {
  const identity = await login(page);
  const root = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "collection-movies");
  const movies = sectionFolder(root, "movie");
  await mkdir(movies, { recursive: true });
  for (const name of ["Collection Alpha", "Collection Beta"])
    await copyFile(
      path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "movies", "Synthetic Movie.mp4"),
      path.join(movies, `${name}.mp4`),
    );
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Collection films", roots: [{ folder: root }] },
  });
  expect(created.status()).toBe(200);
  const library = await created.json();
  try {
    await expect
      .poll(
        async () =>
          (
            await (
              await page.request.get(
                `/api/v1/collections/choices?library_id=${library.id}&kind=movie`,
              )
            ).json()
          ).items.length,
        { timeout: 30000 },
      )
      .toBe(2);
    await openScreen(page, "Collections");
    const saved = savedLibrary(page);
    await createCollection(page, "Evening", library.id);
    await addCollectionItems(page, ["Collection Alpha", "Collection Beta"]);
    const entries = saved.getByRole("list", { name: "Collection entries" });
    await expect(entries.getByRole("listitem")).toHaveCount(2);
    await saved.getByRole("button", { name: "Edit", exact: true }).click();
    await saved.getByRole("button", { name: "Move Collection Beta up", exact: true }).click();
    await expect(entries.getByRole("listitem").first()).toContainText("Collection Beta");
    await saved.getByRole("button", { name: "Rename collection", exact: true }).click();
    const rename = page.getByRole("dialog", { name: "Rename collection", exact: true });
    await rename.getByLabel("Name", { exact: true }).fill("Night");
    await rename.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(saved.getByRole("heading", { name: "Night", exact: true })).toBeVisible();
    await saved.getByRole("button", { name: "Done", exact: true }).click();
    const collection = (
      await (await page.request.get(`/api/v1/collections?library_id=${library.id}`)).json()
    ).items[0];
    expect(collection.name).toBe("Night");
    const openNight = saved.getByRole("button", { name: "Night 2 items", exact: true });
    await page.reload();
    await openScreen(page, "Collections");
    await openNight.click();
    await expect(entries.getByRole("listitem").first()).toContainText("Collection Beta");
    await entries
      .getByRole("listitem")
      .first()
      .getByRole("button", { name: "Collection Beta", exact: true })
      .click();
    const movies = page.getByRole("region", { name: "Movie library" });
    await expect(
      movies.getByRole("heading", { name: "Collection Beta", exact: true }),
    ).toBeVisible();
    await movies.getByRole("button", { name: "Play movie", exact: true }).click();
    const player = page.getByRole("main", { name: "Video player" });
    await expect(player).toBeVisible();
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime), {
        timeout: 20000,
      })
      .toBeGreaterThan(0);
    await player.getByRole("button", { name: "Close player" }).click();
    await movies.getByRole("button", { name: "Add to watchlist", exact: true }).click();
    await expect(
      movies.getByRole("button", { name: "Remove from watchlist", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await openScreen(page, "Collections");
    await saved.getByRole("button", { name: "Watchlist", exact: true }).click();
    const watchlist = saved.getByRole("list", { name: "Watchlist entries" });
    await expect(watchlist).toContainText("Collection Beta");
    await page.reload();
    await openScreen(page, "Collections");
    await saved.getByRole("button", { name: "Watchlist", exact: true }).click();
    await expect(watchlist).toContainText("Collection Beta");
    await watchlist.getByRole("button", { name: "More for Collection Beta", exact: true }).click();
    await page.getByRole("menuitem", { name: "Remove from watchlist", exact: true }).click();
    await expect(watchlist.getByRole("listitem")).toHaveCount(0);
    await saved.getByRole("button", { name: "Collections", exact: true }).click();
    await openNight.click();
    await saved.getByRole("button", { name: "Edit", exact: true }).click();
    await saved.getByRole("button", { name: "Remove Collection Alpha", exact: true }).click();
    await expect(entries.getByRole("listitem")).toHaveCount(1);
    await saved.getByRole("button", { name: "Delete collection" }).click();
    await respondToConfirmation(page, true);
    await expect(saved.getByRole("button", { name: /^Night / })).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    await removeTestLibraries([library.id]);
  }
});

test("protected collections clear when the library is locked", async ({ page }) => {
  const identity = await login(page);
  const root = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "collection-private");
  const adult = sectionFolder(root, "adult");
  await mkdir(adult, { recursive: true });
  await copyFile(
    path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "movies", "Synthetic Movie.mp4"),
    path.join(adult, "Private saved video.mp4"),
  );
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Private saved library", roots: [{ folder: root }] },
  });
  expect(created.status()).toBe(200);
  const parent: { id: string } = await created.json();
  let library: { id: string } | undefined;
  try {
    expect(
      (
        await page.request.put("/api/v1/protected/pin", {
          headers: { "X-CSRF-Token": identity.csrf },
          data: { pin: "123456", password: process.env.E2E_ADMIN_PASSWORD },
        })
      ).status(),
    ).toBe(204);
    await page.getByRole("button", { name: "Unlock protected libraries" }).click();
    await page.getByLabel("PIN", { exact: true }).fill("123456");
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    await expect(page.getByRole("button", { name: "Hide protected libraries" })).toBeVisible();
    const libraries = (await (await page.request.get("/api/v1/libraries")).json()) as {
      id: string;
      parent_id?: string | null;
    }[];
    const privateLibrary = libraries.find((entry) => entry.parent_id === parent.id)!;
    library = privateLibrary;
    await expect
      .poll(
        async () =>
          (
            await (
              await page.request.get(
                `/api/v1/collections/choices?library_id=${privateLibrary.id}&kind=adult`,
              )
            ).json()
          ).items.length,
        { timeout: 30000 },
      )
      .toBe(1);
    await openScreen(page, "Collections");
    const saved = savedLibrary(page);
    await createCollection(page, "Private saved collection", privateLibrary.id);
    await addCollectionItems(page, ["Private saved video"]);
    await expect(saved.getByRole("list", { name: "Collection entries" })).toContainText(
      "Private saved video",
    );
    let catalogReadsWhileHiding = 0;
    const countCatalogRead = (request: import("@playwright/test").Request) => {
      if (new URL(request.url()).pathname === "/api/v1/items") catalogReadsWhileHiding++;
    };
    page.on("request", countCatalogRead);
    await page.route("**/api/v1/protected/lock", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "temporarily_unavailable" }),
      }),
    );
    await page.getByRole("button", { name: "Hide protected libraries", exact: true }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(saved).toHaveCount(0);
    await expect(page.getByText("Private saved video", { exact: true })).toHaveCount(0);
    await page.waitForTimeout(350);
    expect(catalogReadsWhileHiding).toBe(0);
    page.off("request", countCatalogRead);
    await page.unroute("**/api/v1/protected/lock");
    await page.getByRole("button", { name: "Retry hide", exact: true }).click();
    await expect(saved).toBeVisible();
    await expect(saved).not.toContainText("Private saved library (Private)");
    await expect(saved).not.toContainText("Private saved video");
    await expect(saved).not.toContainText("Private saved collection");
    expect((await (await page.request.get("/api/v1/collections")).json()).items).toHaveLength(0);
  } finally {
    await removeTestLibraries([...new Set([library?.id ?? parent.id, parent.id])]);
  }
});
