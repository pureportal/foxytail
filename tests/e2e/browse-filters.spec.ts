import { test, expect, openScreen, openSettingsPage, type Page } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { Identity, MoviePage, TelevisionSeriesPage } from "@foxytail/contracts";
import { removeTestLibraries } from "./support/library-cleanup";

const token = `Zephyr${randomUUID().slice(0, 8)}`;
const films = [
  ["Alpha", 1995, ["Drama"]],
  ["Beta", 2005, ["Comedy"]],
  ["Gamma", 2015, ["Drama", "Thriller"]],
  ["Delta", 1999, ["Mystery"]],
] as const;
const libraries: string[] = [];

async function signIn(page: Page, target = "/") {
  await page.goto(target);
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function accessible(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((violation) => violation.id)).toEqual([]);
}

test.describe.serial("Title filters and navigation", () => {
  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage();
    await signIn(page);
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
    const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
    const source = path.join(data, "movies", "Synthetic Movie.mp4");
    const movieRoot = path.join(data, `filter-films-${token}`);
    for (const [name, year, genres] of films) {
      const folder = path.join(movieRoot, `${token} ${name} (${year})`);
      await mkdir(folder, { recursive: true });
      await copyFile(source, path.join(folder, `${token} ${name}.mp4`));
      await writeFile(
        path.join(folder, `${token} ${name}.nfo`),
        `<movie><title>${token} ${name}</title><year>${year}</year>${genres.map((genre) => `<genre>${genre}</genre>`).join("")}</movie>`,
      );
    }
    const showRoot = path.join(data, `filter-shows-${token}`, `${token} Show`);
    await mkdir(showRoot, { recursive: true });
    await writeFile(
      path.join(showRoot, "tvshow.nfo"),
      `<tvshow><title>${token} Show</title><plot>${token} series plot</plot><genre>Mystery</genre></tvshow>`,
    );
    await copyFile(source, path.join(showRoot, `${token} Show S01E01.mp4`));
    for (const [name, kind, root] of [
      [`Filter films ${token}`, "movie", movieRoot],
      [`Filter shows ${token}`, "series", path.dirname(showRoot)],
    ]) {
      const response = await page.request.post("/api/v1/libraries", {
        headers: { "X-CSRF-Token": identity.csrf },
        data: { name, folders: [{ kind, path: root }] },
      });
      expect(response.status()).toBe(200);
      libraries.push((await response.json()).id);
    }
    await expect
      .poll(
        async () => {
          const movies: MoviePage = await (
            await page.request.get(`/api/v1/movies?query=${token}&limit=10`)
          ).json();
          const series: TelevisionSeriesPage = await (
            await page.request.get(`/api/v1/television/series?query=${token}`)
          ).json();
          return [movies.items.length, series.items[0]?.genres ?? []];
        },
        { timeout: 30000 },
      )
      .toEqual([4, ["Mystery"]]);
    const items = await (
      await page.request.get(`/api/v1/items?query=${encodeURIComponent(`${token} Gamma`)}`)
    ).json();
    const gamma = items.items.find((item: { title: string }) => item.title === `${token} Gamma`);
    const watched = await page.request.put(`/api/v1/items/${gamma.id}/watched`, {
      headers: { "X-CSRF-Token": identity.csrf },
      data: { watched: true },
    });
    expect(watched.ok()).toBeTruthy();
    await page.close();
  });

  test.afterAll(async () => {
    await removeTestLibraries(libraries);
  });

  test("movie filters, sorting and search are reflected in the address", async ({ page }) => {
    await signIn(page, `/movies?q=${token}`);
    const region = page.getByRole("region", { name: "Movie library" });
    const posters = region.getByRole("list", { name: "Movies", exact: true }).getByRole("listitem");
    await expect(posters).toHaveCount(4);
    await region.getByRole("button", { name: "Genres", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Genres", exact: true })
      .getByRole("checkbox", { name: "Drama", exact: true })
      .check();
    await page
      .getByRole("dialog", { name: "Genres", exact: true })
      .getByRole("button", { name: "Done", exact: true })
      .click();
    await expect(posters).toHaveCount(2);
    await expect(page).toHaveURL(/genre=Drama/);
    await region.getByRole("combobox", { name: "Decade", exact: true }).selectOption("1990");
    await expect(posters).toHaveText([new RegExp(`${token} Alpha`)]);
    await region.getByRole("button", { name: "Clear filters", exact: true }).click();
    await expect(posters).toHaveCount(4);
    await expect(page).toHaveURL(new RegExp(`/movies\\?q=${token}$`));
    await region.getByRole("combobox", { name: "Status", exact: true }).selectOption("watched");
    await expect(posters).toHaveText([new RegExp(`${token} Gamma`)]);
    await region.getByRole("combobox", { name: "Status", exact: true }).selectOption("unwatched");
    await expect(posters).toHaveCount(3);
    await region.getByRole("combobox", { name: "Status", exact: true }).selectOption("");
    await region.getByRole("button", { name: /^Order by:/ }).click();
    await page.getByRole("menuitemradio", { name: "Year: newest", exact: true }).click();
    await expect(posters.locator(".media-poster-title")).toHaveText(
      ["Gamma", "Beta", "Delta", "Alpha"].map((name) => `${token} ${name}`),
    );
    await page.reload();
    await expect(
      region.getByRole("button", { name: "Order by: Year: newest", exact: true }),
    ).toBeVisible();
    await expect(posters.first()).toContainText(`${token} Gamma`);
    const search = region.getByRole("searchbox", { name: "Search movies", exact: true });
    await search.fill(`${token} Bet`);
    await expect(posters).toHaveCount(1);
    await search.fill("no-such-title-%_");
    await expect(region.getByRole("heading", { name: "No matching movies" })).toBeVisible();
    await region.locator(".empty-state").getByRole("button", { name: "Clear filters" }).click();
    await expect(search).toHaveValue("");
    await expect(page).toHaveURL(/\/movies$/);
    await accessible(page);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("quick and advanced movie filters combine", async ({ page }) => {
    await signIn(page, `/movies?q=${token}`);
    const region = page.getByRole("region", { name: "Movie library" });
    const posters = region.getByRole("list", { name: "Movies", exact: true }).getByRole("listitem");
    await expect(posters).toHaveCount(4);
    await region.getByRole("button", { name: "Unwatched", exact: true }).click();
    await expect(posters).toHaveCount(3);
    await expect(page).toHaveURL(/status=unwatched/);
    await region.getByRole("button", { name: "More filters", exact: true }).click();
    await region.getByRole("button", { name: "Exclude genres", exact: true }).click();
    const exclude = page.getByRole("dialog", { name: "Exclude genres", exact: true });
    await exclude.getByRole("checkbox", { name: "Drama", exact: true }).check();
    await exclude.getByRole("button", { name: "Done", exact: true }).click();
    await expect(posters.locator(".media-poster-title")).toHaveText(
      ["Beta", "Delta"].map((name) => `${token} ${name}`),
    );
    await expect(page).toHaveURL(/without=Drama/);
    await expect(region.getByRole("button", { name: "Remove excluded genre Drama" })).toBeVisible();
    await region.getByRole("button", { name: "Genres", exact: true }).click();
    const genres = page.getByRole("dialog", { name: "Genres", exact: true });
    await genres.getByRole("checkbox", { name: "Comedy", exact: true }).check();
    await genres.getByRole("checkbox", { name: "Mystery", exact: true }).check();
    await genres.getByRole("button", { name: "Done", exact: true }).click();
    await expect(region.getByRole("heading", { name: "No matching movies" })).toBeVisible();
    await region.getByRole("combobox", { name: "Genre match", exact: true }).selectOption("any");
    await expect(posters).toHaveCount(2);
    await expect(page).toHaveURL(/match=any/);
    await page.reload();
    await expect(posters).toHaveCount(2);
    await expect(region.getByRole("combobox", { name: "Genre match", exact: true })).toHaveValue(
      "any",
    );
    await accessible(page);
    await region.getByRole("button", { name: "Clear filters", exact: true }).first().click();
    await expect(posters).toHaveCount(4);
  });

  test("details use the address so back, forward and reload keep the place", async ({ page }) => {
    await signIn(page, `/movies?q=${token}&genre=Comedy`);
    const region = page.getByRole("region", { name: "Movie library" });
    const poster = region.getByRole("button", { name: `${token} Beta (2005)`, exact: true });
    await poster.click();
    const heading = region.getByRole("heading", { name: `${token} Beta`, level: 1 });
    await expect(heading).toBeFocused();
    await expect(page).toHaveURL(/\/movies\/[0-9a-f-]{36}\?q=.*genre=Comedy/);
    await page.goBack();
    await expect(poster).toBeFocused();
    await expect(
      region.getByRole("button", { name: "Remove genre Comedy", exact: true }),
    ).toBeVisible();
    await page.goForward();
    await expect(heading).toBeVisible();
    await page.reload();
    await expect(heading).toBeVisible();
    await region.getByRole("button", { name: "Back to movies", exact: true }).click();
    await expect(poster).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/movies\\?q=${token}&genre=Comedy$`));
    await page.goto("/movies/00000000-0000-4000-8000-000000000000");
    await expect(page.getByRole("heading", { name: "Movies", exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/movies$/);
    await expect(page.getByRole("alert")).toBeVisible();
    await page.goto("/settings/libraries");
    await expect(page.getByRole("tab", { name: "Libraries", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await openSettingsPage(page, "Devices");
    await expect(page).toHaveURL(/\/settings\/devices$/);
    await page.goto("/unknown-place");
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test("series use local genres and remember filters between screens", async ({ page }) => {
    await signIn(page, `/series?q=${token}`);
    const region = page.getByRole("region", { name: "Series library" });
    await region.getByRole("button", { name: "Genres", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Genres", exact: true })
      .getByRole("checkbox", { name: "Mystery", exact: true })
      .check();
    await page
      .getByRole("dialog", { name: "Genres", exact: true })
      .getByRole("button", { name: "Done", exact: true })
      .click();
    const show = region.getByRole("button", { name: `${token} Show`, exact: true });
    await expect(show).toBeVisible();
    await openScreen(page, "Library");
    await openScreen(page, "Series");
    await expect(page).toHaveURL(/genre=Mystery/);
    await show.click();
    await expect(region.getByText(`${token} series plot`, { exact: true })).toBeVisible();
    await openScreen(page, "Series");
    await expect(show).toBeVisible();
    await page.goto(`/?q=${token}&type=series`);
    await expect(page.getByRole("combobox", { name: "Type", exact: true })).toHaveValue("series");
    await expect(page.getByRole("heading", { name: `${token} Show`, exact: true })).toBeVisible();
  });

  test("phones use a bottom bar, a destination sheet and collapsible filters", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, `/movies?q=${token}`);
    const navigation = page.getByRole("navigation", { name: "Main", exact: true });
    const more = navigation.getByRole("button", { name: "More", exact: true });
    await expect(navigation.getByRole("button", { name: "Settings", exact: true })).toBeHidden();
    const bar = await navigation.boundingBox();
    expect(844 - (bar!.y + bar!.height)).toBeGreaterThanOrEqual(0);
    expect(844 - (bar!.y + bar!.height)).toBeLessThanOrEqual(16);
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(more).toBeFocused();
    const genre = page.getByRole("button", { name: "Genres", exact: true });
    await expect(genre).toBeHidden();
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await genre.click();
    await page
      .getByRole("dialog", { name: "Genres", exact: true })
      .getByRole("checkbox", { name: "Thriller", exact: true })
      .check();
    await page
      .getByRole("dialog", { name: "Genres", exact: true })
      .getByRole("button", { name: "Done", exact: true })
      .click();
    await expect(page.getByRole("button", { name: /^Filters/ })).toContainText("1");
    await expect(
      page.getByRole("list", { name: "Movies", exact: true }).getByRole("listitem"),
    ).toHaveCount(1);
    await accessible(page);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const screen of ["Library", "Movies", "Series", "Music", "Collections", "Settings"]) {
        await openScreen(page, screen);
        await expect(
          page.getByRole("heading", { name: screen, exact: true }).first(),
        ).toBeVisible();
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          .toBeTruthy();
      }
    }
    await expect(navigation.getByRole("button", { name: "More", exact: true })).toHaveAttribute(
      "data-active",
    );
  });
});
