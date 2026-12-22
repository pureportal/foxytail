import { mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { test, expect, openScreen, type Page, enterCredentials } from "./fixtures";
import { createBookLibrary } from "./support/book-files";
import { sectionFolder } from "../support/library-sections";

async function bookText(page: Page, text: string) {
  await expect
    .poll(
      async () => {
        const frames = page
          .frames()
          .filter((frame) => !frame.isDetached() && frame.url().startsWith("blob:"));
        const counts = await Promise.all(
          frames.map((frame) =>
            frame
              .getByText(text)
              .count()
              .catch(() => 0),
          ),
        );
        return counts.some((count) => count > 0);
      },
      { timeout: 20000 },
    )
    .toBe(true);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join("test-results", "books", `${name}.png`) });
}

test("books, comics and manga are browsed, read and resumed across formats", async ({ page }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/me")).json();
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const root = path.join(data, "reading");
  const folders = await createBookLibrary(
    path.join(data, "reading-files"),
    process.env.MEDIA_FFMPEG ?? "ffmpeg",
  );
  await mkdir(path.dirname(sectionFolder(root, "book")), { recursive: true });
  await rename(folders.books, sectionFolder(root, "book"));
  await rename(folders.manga, sectionFolder(root, "manga"));
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Reading room", roots: [{ folder: root }] },
  });
  expect(created.status()).toBe(201);
  const library = (await created.json()) as { id: string };
  const scan = await page.request.post(`/api/v1/libraries/${library.id}/scan`, {
    headers: { "X-CSRF-Token": identity.csrf },
  });
  expect(scan.ok()).toBe(true);
  await expect
    .poll(
      async () =>
        ((await (await page.request.get("/api/v1/books?limit=100")).json()).items ?? []).length,
      {
        timeout: 60000,
      },
    )
    .toBe(5);

  await openScreen(page, "Books");
  await expect(page.getByRole("heading", { name: "Books", exact: true })).toBeVisible();
  const categories = page.getByRole("navigation", { name: "Book categories" });
  await expect(categories.getByRole("button", { name: "Manga", exact: true })).toBeVisible();
  const grid = page.getByRole("list", { name: "Books", exact: true });
  await expect(grid.getByRole("button", { name: "Dune by Frank Herbert" })).toBeVisible();
  await expect(
    grid.getByRole("button", { name: "A Wizard of Earthsea by Ursula K. Le Guin" }),
  ).toBeVisible();
  await expect(grid.locator(".artwork img").first()).toBeVisible();
  await shot(page, "library");

  await categories.getByRole("button", { name: "Manga", exact: true }).click();
  await expect(grid.getByRole("listitem")).toHaveCount(2);
  await page
    .getByRole("group", { name: "Group by" })
    .getByRole("button", { name: "Series", exact: true })
    .click();
  const series = page.getByRole("list", { name: "Series", exact: true });
  await expect(series.getByText("2 volumes")).toBeVisible();
  await series.getByRole("button", { name: "Akira" }).click();
  await expect(page.getByRole("button", { name: "Remove series Akira" })).toBeVisible();
  await expect(grid.getByRole("listitem")).toHaveCount(2);
  await shot(page, "manga-series");

  await categories.getByRole("button", { name: "All", exact: true }).click();
  await grid.getByRole("button", { name: "Dune by Frank Herbert" }).click();
  await expect(page.getByRole("heading", { name: "Dune", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Frank Herbert", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Dune Chronicles · Vol. 1" })).toBeVisible();
  await expect(page.getByText("Chilton Books")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Language" })).toHaveValue("en");
  await shot(page, "detail");
  await page.getByRole("button", { name: "Chilton Books", exact: true }).click();
  await expect(grid.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Remove publisher Chilton Books", exact: true }).click();
  await grid.getByRole("button", { name: "Dune by Frank Herbert" }).click();
  await expect(page.getByRole("heading", { name: "Dune", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Read", exact: true }).click();
  const reader = page.getByRole("dialog", { name: "Dune" });
  await expect(reader).toBeVisible();
  await bookText(page, "Chapter 1, paragraph 1.");
  await expect(reader.locator(".reader-percent")).toHaveText(/^\d+%$/);
  const percent = async () => parseInt(await reader.locator(".reader-percent").innerText(), 10);
  const start = await percent();
  await shot(page, "epub-reader");
  for (let turn = 0; turn < 3; turn++) await page.keyboard.press("ArrowRight");
  await expect.poll(percent).toBeGreaterThan(start);
  await reader.getByRole("button", { name: "Contents", exact: true }).click();
  await reader.getByRole("button", { name: "Chapter 2", exact: true }).click();
  await expect(reader.locator(".reader-title span")).toHaveText("Chapter 2");
  await bookText(page, "Chapter 2, paragraph 1.");
  await reader.getByRole("button", { name: "Reading settings", exact: true }).click();
  await reader.getByRole("button", { name: "Dark", exact: true }).click();
  await reader.getByRole("button", { name: "Increase text size", exact: true }).click();
  await expect(reader).toHaveAttribute("data-dark", "true");
  await expect(reader.getByText("110%")).toBeVisible();
  await shot(page, "epub-settings");
  await page.keyboard.press("Escape");
  await expect(reader.getByRole("complementary", { name: "Reading settings" })).toBeHidden();
  await expect(reader.getByRole("button", { name: "Reading settings", exact: true })).toBeFocused();
  const reading = await percent();
  await reader.getByRole("combobox", { name: "Language" }).selectOption("de");
  await expect(page).toHaveURL(/read=/);
  await expect(reader.getByRole("combobox", { name: "Language" })).toHaveValue("de");
  await bookText(page, "Chapter 2, paragraph 1.");
  await expect.poll(percent).toBeGreaterThanOrEqual(reading - 5);
  const saved = page.waitForResponse(
    (response) => response.url().includes("/progress") && response.request().method() === "PUT",
  );
  await page.keyboard.press("Escape");
  await expect(reader).toBeHidden();
  expect((await saved).status()).toBe(200);
  await expect(page.getByRole("button", { name: "Continue reading", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Language" })).toHaveValue("de");
  await page.getByRole("button", { name: "Back to books", exact: true }).click();
  const shelf = page.getByRole("region", { name: "Continue reading" });
  await expect(shelf.getByRole("button", { name: /^Dune, \d+% read$/ })).toBeVisible();

  await grid.getByRole("button", { name: "The Field Guide by Ada Example" }).click();
  await page.getByRole("button", { name: "Read", exact: true }).click();
  const pdf = page.getByRole("dialog", { name: "The Field Guide" });
  await expect(pdf.getByRole("img", { name: "Page 1" })).toBeVisible();
  await expect(pdf.locator(".reader-position")).toHaveText("Page 1 of 3");
  await page.keyboard.press("ArrowRight");
  await expect(pdf.locator(".reader-position")).toHaveText("Page 2 of 3");
  await shot(page, "pdf-reader");
  await pdf.locator(".reader-stage").hover();
  await pdf.getByRole("button", { name: "Close book", exact: true }).click();
  await page.getByRole("button", { name: "Back to books", exact: true }).click();

  await grid.getByRole("button", { name: "A Wizard of Earthsea by Ursula K. Le Guin" }).click();
  await page.getByRole("button", { name: "Read", exact: true }).click();
  await bookText(page, "Ged walked along the shore of Gont");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Back to books", exact: true }).click();

  await categories.getByRole("button", { name: "Manga", exact: true }).click();
  await grid.getByRole("button", { name: /^Tetsuo by Katsuhiro Otomo/ }).click();
  const volumes = page.getByRole("list", { name: "Akira volumes" });
  await expect(volumes.getByRole("listitem")).toHaveCount(2);
  await expect(volumes.getByRole("button", { name: "More for Tetsuo" })).toHaveCount(0);
  await volumes
    .getByRole("button", { name: /^Kaneda by Katsuhiro Otomo/ })
    .click({ button: "right" });
  const volumeMenu = page.getByRole("menu", { name: "Kaneda actions" });
  await expect(volumeMenu.getByRole("menuitem")).toHaveText([
    "Details",
    "Add to favorites",
    "Mark as finished",
  ]);
  await volumeMenu.getByRole("menuitem", { name: "Add to favorites" }).click();
  await volumes.getByRole("button", { name: "More for Kaneda" }).click();
  await expect(volumeMenu.getByRole("menuitem", { name: "Remove from favorites" })).toBeVisible();
  await volumeMenu.getByRole("menuitem", { name: "Remove from favorites" }).click();
  await expect(volumeMenu).toHaveCount(0);
  await page.getByRole("button", { name: "Read", exact: true }).click();
  const comic = page.getByRole("dialog", { name: "Tetsuo" });
  await expect(comic.getByRole("img", { name: "Page 1" })).toBeVisible();
  await expect(comic.locator(".reader-position")).toHaveText("Page 1 of 5");
  await page.keyboard.press("ArrowLeft");
  await expect(comic.locator(".reader-position")).toHaveText("Pages 2–3 of 5");
  await expect(comic.getByRole("img", { name: "Page 3" })).toBeVisible();
  await shot(page, "manga-spread");
  await comic.locator(".reader-stage").hover();
  await comic.getByRole("button", { name: "Pages", exact: true }).click();
  await comic.getByRole("button", { name: "Page 5", exact: true }).click();
  await expect(comic.locator(".reader-position")).toHaveText("Page 5 of 5");
  await expect(comic.getByRole("button", { name: "Pages", exact: true })).toBeFocused();
  await comic.getByRole("button", { name: "Close book", exact: true }).click();
  await expect(page.getByRole("button", { name: "Read again", exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Back to books", exact: true }).click();
  await expect(grid.getByRole("listitem").first()).toBeVisible();
  await shot(page, "mobile-library");
  await grid.getByRole("button", { name: /^Kaneda by Katsuhiro Otomo/ }).click();
  await shot(page, "mobile-detail");
  await page.getByRole("button", { name: "Read", exact: true }).click();
  const mobile = page.getByRole("dialog", { name: "Kaneda" });
  await expect(mobile.getByRole("img", { name: "Page 1" })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(mobile.locator(".reader-position")).toHaveText("Page 2 of 5");
  await shot(page, "mobile-manga");
});

test("a link to a missing book returns to Books and says why", async ({ page }) => {
  await page.goto("/books/00000000-0000-4000-8000-000000000000");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Books", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/books$/);
  await expect(page.getByRole("region", { name: "Books" })).toHaveAttribute("aria-busy", "false");
  await expect(page.getByRole("alert")).toBeVisible();
});
