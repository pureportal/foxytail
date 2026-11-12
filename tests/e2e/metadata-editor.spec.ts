import { test, expect, type Page } from "./fixtures";
import { designFixture } from "./support/design-fixture";

const reference = { entity: "movie", id: "438631", locale: "en" };

async function editorFixture(page: Page) {
  const unhandled = await designFixture(page);
  const saved: unknown[] = [];
  const chosen: string[] = [];
  let artwork: { kind: string; id: string; fingerprint: string; backdrop_fingerprint?: string } = {
    kind: "item",
    id: "one",
    fingerprint: "a".repeat(64),
  };
  await page.route("**/api/v1/items/one", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    saved.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/artwork/item/one/selection", (route) =>
    route.fulfill({
      json: {
        mode: chosen.length ? "custom" : "local",
        integration_id: null,
        reference: null,
        providers: [
          {
            integration_id: "tmdb",
            name: "TMDB",
            provider: "tmdb",
            entities: ["movie"],
            references: [reference],
          },
        ],
        artwork,
        scan: null,
        pending: null,
      },
    }),
  );
  await page.route(
    (url) => url.pathname === "/api/v1/artwork/item/one/images",
    (route) =>
      route.fulfill({
        json: {
          posters: [
            { file: "en-poster.jpg", width: 2000, height: 3000, language: "en", rating: 6 },
            { file: "de-poster.jpg", width: 1000, height: 1500, language: "de", rating: 5 },
          ],
          backdrops: [
            { file: "clean-backdrop.jpg", width: 3840, height: 2160, language: null, rating: 7 },
          ],
        },
      }),
  );
  await page.route("**/api/v1/artwork/item/one/images/*", async (route) => {
    const variant = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const body = route.request().postDataJSON() as { file: string; reference: unknown };
    expect(body.reference).toEqual(reference);
    chosen.push(`${variant}:${body.file}`);
    artwork =
      variant === "poster"
        ? { ...artwork, fingerprint: "c".repeat(64) }
        : { ...artwork, backdrop_fingerprint: "d".repeat(64) };
    await route.fulfill({ json: artwork });
  });
  await page.route("**/api/v1/discover/images/**", (route) =>
    route.fulfill({
      json: {
        data_url:
          "data:image/svg+xml;base64," +
          Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="teal"/></svg>',
          ).toString("base64"),
      },
    }),
  );
  return { unhandled, saved, chosen };
}

async function openEditor(page: Page) {
  await page.goto("/");
  const card = page
    .locator(".media-poster")
    .filter({ has: page.getByRole("button", { name: "The Long Journey Home", exact: true }) });
  await card.getByRole("button", { name: "More for The Long Journey Home", exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit metadata", exact: true }).click();
  return page.getByRole("dialog", { name: "Edit metadata", exact: true });
}

test("metadata fields edit genres, locks and save with the keyboard", async ({ page }) => {
  const { unhandled, saved } = await editorFixture(page);
  const dialog = await openEditor(page);
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("The Long Journey Home");
  const genres = dialog.getByLabel("Genres", { exact: true });
  await genres.fill("Drama");
  await genres.press("Enter");
  await genres.fill("Mystery, Thriller");
  await dialog.getByRole("button", { name: "Remove Adventure", exact: true }).click();
  await expect(
    dialog.getByRole("list", { name: "Selected genres" }).getByRole("listitem"),
  ).toHaveText(["Drama", "Mystery", "Thriller"]);
  await dialog.getByLabel("Lock genres", { exact: true }).check();
  await dialog.getByRole("button", { name: "Revert", exact: true }).click();
  await expect(
    dialog.getByRole("list", { name: "Selected genres" }).getByRole("listitem"),
  ).toHaveText(["Adventure"]);
  await expect(dialog.getByLabel("Lock genres", { exact: true })).not.toBeChecked();
  await dialog.getByLabel("Year", { exact: true }).fill("2026");
  await dialog.getByLabel("Edition", { exact: true }).fill("Director's Cut");
  await dialog.getByLabel("Lock year", { exact: true }).check();
  await dialog.getByLabel("Edition", { exact: true }).press("Control+s");
  await expect(dialog.getByRole("status")).toHaveText("Metadata saved.");
  expect(saved).toEqual([
    {
      title: "The Long Journey Home",
      metadata: { year: 2026, genres: ["Adventure"], edition: "Director's Cut" },
      locked_fields: ["year"],
    },
  ]);
  expect(unhandled).toEqual([]);
});

test("artwork picker chooses provider posters and backdrops by language", async ({ page }) => {
  const { unhandled, chosen } = await editorFixture(page);
  const dialog = await openEditor(page);
  await dialog.getByRole("button", { name: "Artwork", exact: true }).click();
  const poster = dialog.getByRole("region", { name: "Poster", exact: true });
  await poster.getByRole("button", { name: "Browse", exact: true }).click();
  const choices = dialog.getByRole("list", { name: "Poster choices" });
  await expect(choices.getByRole("listitem")).toHaveCount(2);
  await dialog
    .getByRole("group", { name: "Image language" })
    .getByRole("button", { name: "German" })
    .click();
  await expect(choices.getByRole("listitem")).toHaveCount(1);
  await choices.getByRole("button", { name: /Use poster 1000×1500/ }).click();
  await expect.poll(() => chosen).toEqual(["poster:de-poster.jpg"]);
  const backdrop = dialog.getByRole("region", { name: "Backdrop", exact: true });
  await backdrop.getByRole("button", { name: "Browse", exact: true }).click();
  await dialog
    .getByRole("list", { name: "Backdrop choices" })
    .getByRole("button", { name: /Use backdrop 3840×2160/ })
    .click();
  await expect.poll(() => chosen).toEqual(["poster:de-poster.jpg", "backdrop:clean-backdrop.jpg"]);
  await expect(dialog.getByRole("combobox", { name: "Artwork source", exact: true })).toHaveValue(
    "custom",
  );
  await expect(
    backdrop.getByRole("button", { name: "Remove backdrop", exact: true }),
  ).toBeVisible();
  expect(unhandled).toEqual([]);
});
