import { test, expect, type Page } from "./fixtures";
import { designFixture } from "./support/design-fixture";

function movie(id: string, title: string) {
  return {
    id,
    library_id: "films",
    title,
    year: 2025,
    external_ids: {},
    protected: false,
    edition_count: 1,
    version_count: 1,
    available_count: 1,
    watched: false,
    favorite: false,
    genres: [],
  };
}

const answer = {
  intro: "Quiet, thoughtful journeys.",
  integration_id: "tmdb",
  sources: [{ title: "Upcoming releases", url: "https://example.com/upcoming" }],
  picks: [
    {
      title: "The Long Journey Home",
      year: 2025,
      kind: "movie",
      reason: "A slow road movie that matches your favorites.",
      movie: movie("design-1", "The Long Journey Home"),
      series: null,
      discover: null,
    },
    {
      title: "Arrival",
      year: 2016,
      kind: "movie",
      reason: "Calm science fiction about language.",
      movie: null,
      series: null,
      discover: {
        id: "329865",
        entity: "movie",
        kind: "movie",
        title: "Arrival",
        original_title: null,
        creators: [],
        format: null,
        year: 2016,
        release_date: "2016-11-10",
        overview: "Linguist meets visitors.",
        rating: 7.6,
        votes: 18000,
        poster: null,
        backdrop: null,
        genres: [],
        original_language: "en",
        in_library: false,
        request: null,
        library_languages: [],
      },
    },
  ],
};

async function askFixture(page: Page) {
  const unhandled = await designFixture(page);
  const asked: unknown[] = [];
  await page.route("**/api/v1/server/capabilities", (route) =>
    route.fulfill({
      json: {
        server_id: "layout-server",
        api_version: "1",
        delivery: ["original"],
        video_transcoding: false,
        assistant: true,
      },
    }),
  );
  await page.route("**/api/v1/recommendations**", async (route) => {
    if (route.request().method() === "POST") {
      asked.push(route.request().postDataJSON());
      await route.fulfill({ json: { id: `turn-${asked.length}`, state: "running" } });
      return;
    }
    await route.fulfill({
      json: {
        id: new URL(route.request().url()).pathname.split("/").at(-1),
        state: "done",
        answer,
      },
    });
  });
  await page.route("**/api/v1/discover/details**", (route) =>
    route.fulfill({
      json: {
        overview: null,
        tagline: null,
        runtime: null,
        pages: null,
        volumes: null,
        status: null,
        genres: [],
        seasons: [],
        languages: [],
      },
    }),
  );
  return { unhandled, asked };
}

test("Home asks AI for recommendations and refines them", async ({ page }) => {
  const { unhandled, asked } = await askFixture(page);
  await page.goto("/");
  await page.getByRole("textbox", { name: "Ask AI what to watch" }).fill("Something calm tonight");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page).toHaveURL(/\/ask\?q=Something/);
  await expect(page.getByRole("heading", { name: "Ask AI", level: 1 })).toBeVisible();
  const turn = page.getByRole("region", { name: "Something calm tonight" });
  await expect(turn.getByText("Quiet, thoughtful journeys.")).toBeVisible();
  const picks = turn.getByRole("list", { name: "Recommendations" }).getByRole("listitem");
  await expect(picks).toHaveCount(2);
  await expect(picks.first().getByRole("button", { name: "Play", exact: true })).toBeEnabled();
  await expect(turn.getByRole("link", { name: "Upcoming releases" })).toBeVisible();
  await picks.nth(1).getByRole("button", { name: "Request", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Arrival" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("navigation", { name: "Recommend" })
    .getByRole("button", { name: "Movies" })
    .click();
  await page.getByRole("textbox", { name: "What would you like to watch?" }).fill("Shorter please");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Shorter please" })
      .getByRole("list", { name: "Recommendations" })
      .getByRole("listitem"),
  ).toHaveCount(2);
  expect(asked).toEqual([
    {
      question: "Something calm tonight",
      kind: "any",
      language: expect.any(String),
      previous: [],
    },
    {
      question: "Shorter please",
      kind: "movie",
      language: expect.any(String),
      previous: [
        { question: "Something calm tonight", titles: ["The Long Journey Home", "Arrival"] },
      ],
    },
  ]);
  await picks.first().getByRole("button", { name: "Details", exact: true }).click();
  await expect(page).toHaveURL(/\/movies\/design-1$/);
  expect(unhandled).toEqual([]);
});

test("Ask AI is hidden until AI is set up", async ({ page }) => {
  const unhandled = await designFixture(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Home", level: 1 })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Ask AI what to watch" })).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Ask AI" }),
  ).toHaveCount(0);
  expect(unhandled).toEqual([]);
});
