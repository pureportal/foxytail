import { test, expect, type Page } from "./fixtures";
import { discoverDetails } from "./support/discover-details";
import { designFixture } from "./support/design-fixture";

function movie(id: string, title: string) {
  return {
    id,
    libraryId: "films",
    title,
    year: 2025,
    externalIds: {},
    protected: false,
    editionCount: 1,
    versionCount: 1,
    availableCount: 1,
    watched: false,
    favorite: false,
    genres: [],
  };
}

const answer = {
  intro: "Quiet, thoughtful journeys.",
  integrationId: "tmdb",
  sources: [{ title: "Upcoming releases", url: "https://example.com/upcoming" }],
  picks: [
    {
      title: "The Long Journey Home",
      year: 2025,
      kind: "movie",
      creator: null,
      reason: "A slow road movie that matches your favorites.",
      movie: movie("design-1", "The Long Journey Home"),
      series: null,
      book: null,
      track: null,
      discover: null,
    },
    {
      title: "Arrival",
      year: 2016,
      kind: "movie",
      creator: null,
      reason: "Calm science fiction about language.",
      movie: null,
      series: null,
      book: null,
      track: null,
      discover: {
        id: "329865",
        entity: "movie",
        kind: "movie",
        title: "Arrival",
        originalTitle: null,
        creators: [],
        format: null,
        year: 2016,
        releaseDate: "2016-11-10",
        overview: "Linguist meets visitors.",
        rating: 7.6,
        votes: 18000,
        poster: null,
        backdrop: null,
        genres: [],
        originalLanguage: "en",
        inLibrary: false,
        request: null,
        libraryLanguages: [],
      },
    },
  ],
};

function song(id: string, title: string, artist: string) {
  return {
    title,
    year: 2019,
    kind: "song",
    creator: artist,
    reason: "Keeps the drive moving.",
    movie: null,
    series: null,
    book: null,
    track: { id, releaseId: `album-${id}`, artists: [artist], artwork: null },
    discover: null,
  };
}

const playlist = {
  intro: "Open roads and big choruses.",
  integrationId: null,
  sources: [],
  picks: [song("track-1", "Highway Lights", "The Drivers"), song("track-2", "Coastline", "Mara")],
};

async function askFixture(page: Page, response: unknown = answer) {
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
        speech: false,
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
        answer: response,
      },
    });
  });
  await page.route("**/api/v1/title-details**", (route) =>
    route.fulfill({
      json: discoverDetails(answer.integrationId, { runtime: 116 }),
    }),
  );
  await page.route("**/api/v1/genres?**", (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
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
  await expect(page.getByRole("heading", { name: "Arrival", level: 1 })).toBeFocused();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(picks).toHaveCount(2);
  await page
    .getByRole("group", { name: "Recommend" })
    .getByRole("button", { name: "Movies", exact: true })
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
      spoken: false,
      previous: [],
    },
    {
      question: "Shorter please",
      kind: "movie",
      language: expect.any(String),
      spoken: false,
      previous: [
        { question: "Something calm tonight", titles: ["The Long Journey Home", "Arrival"] },
      ],
    },
  ]);
  await picks.first().getByRole("button", { name: "Open The Long Journey Home" }).click();
  await expect(page).toHaveURL(/\/movies\/design-1$/);
  expect(unhandled).toEqual([]);
});

test("Ask AI suggests per category and saves playlists", async ({ page }) => {
  const { unhandled, asked } = await askFixture(page, playlist);
  const saved: unknown[] = [];
  await page.route("**/api/v1/playlists", async (route) => {
    saved.push(route.request().postDataJSON());
    await route.fulfill({ json: { id: "playlist-1" } });
  });
  await page.goto("/ask");
  const categories = page.getByRole("group", { name: "Recommend" });
  const suggestions = page.getByRole("list", { name: "Suggestions" });
  await expect(
    suggestions.getByRole("button", { name: "Something to watch tonight" }),
  ).toBeVisible();
  await categories.getByRole("button", { name: "Books" }).click();
  await expect(categories.getByRole("button", { name: "Books" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(suggestions.getByRole("button", { name: "A manga to start" })).toBeVisible();
  await expect(suggestions.getByRole("button", { name: "A feel-good movie" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "What would you like to read?" })).toBeVisible();
  await categories.getByRole("button", { name: "Playlists" }).click();
  await suggestions.getByRole("button", { name: "Road trip" }).click();
  const turn = page.getByRole("region", { name: "Road trip" });
  await expect(turn.getByRole("list", { name: "Playlist" }).getByRole("listitem")).toHaveCount(2);
  await expect(turn.getByText("The Drivers")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "What is the playlist for?" })).toHaveAttribute(
    "placeholder",
    "Ask a follow-up",
  );
  await turn.getByRole("button", { name: "Save playlist" }).click();
  await expect(turn.getByRole("button", { name: "Saved" })).toBeDisabled();
  expect(saved).toEqual([
    { name: "Road trip", definition: { kind: "manual", items: ["track-1", "track-2"] } },
  ]);
  await turn
    .getByRole("list", { name: "Follow-ups" })
    .getByRole("button", { name: "Calmer" })
    .click();
  await expect(page.getByRole("region", { name: "Calmer" }).getByText("Coastline")).toBeVisible();
  expect(asked).toEqual([
    {
      question: "Road trip",
      kind: "playlist",
      language: expect.any(String),
      spoken: false,
      previous: [],
    },
    {
      question: "Calmer",
      kind: "playlist",
      language: expect.any(String),
      spoken: false,
      previous: [{ question: "Road trip", titles: ["Highway Lights", "Coastline"] }],
    },
  ]);
  expect(unhandled).toEqual([]);
});

async function enableSpeech(page: Page) {
  await page.route("**/api/v1/server/capabilities", (route) =>
    route.fulfill({
      json: {
        server_id: "layout-server",
        api_version: "1",
        delivery: ["original"],
        video_transcoding: false,
        assistant: true,
        speech: true,
      },
    }),
  );
  await page.route("**/api/v1/speech-models/warm-up", (route) => route.fulfill({ status: 204 }));
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      await context.resume();
      const tone = context.createOscillator();
      const volume = context.createGain();
      const microphone = context.createMediaStreamDestination();
      volume.gain.value = 0.4;
      tone.connect(volume).connect(microphone);
      volume.gain.setValueAtTime(0, context.currentTime + 0.8);
      tone.start();
      return microphone.stream;
    };
  });
}

test("Ask AI takes a spoken question and shows what it understood", async ({ page }) => {
  const { unhandled, asked } = await askFixture(page, {
    ...answer,
    understood: "A nice horror movie with some fun",
  });
  await enableSpeech(page);
  const recordings: Buffer[] = [];
  await page.route("**/api/v1/speech/transcriptions", async (route) => {
    recordings.push(route.request().postDataBuffer()!);
    await route.fulfill({ json: { text: "A nice horror smoothie with some run" } });
  });
  await page.goto("/ask");
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop listening", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const turn = page.getByRole("region", { name: "A nice horror movie with some fun" });
  await expect(turn.getByText("Quiet, thoughtful journeys.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Speak", exact: true })).toBeEnabled();
  expect(recordings).toHaveLength(1);
  const wav = recordings[0];
  expect(wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
  expect(wav.readUInt16LE(22)).toBe(1);
  expect(wav.readUInt32LE(24)).toBe(16_000);
  expect(wav.readUInt16LE(34)).toBe(16);
  expect(wav.readUInt32LE(40) / 32_000).toBeGreaterThan(1.5);
  expect(asked).toEqual([
    {
      question: "A nice horror smoothie with some run",
      kind: "any",
      language: expect.any(String),
      spoken: true,
      previous: [],
    },
  ]);
  expect(unhandled).toEqual([]);
});

test("Ask AI reports unclear speech without moving the page", async ({ page }) => {
  const { unhandled } = await askFixture(page, answer);
  await enableSpeech(page);
  await page.route("**/api/v1/speech/transcriptions", (route) =>
    route.fulfill({ status: 422, json: { code: "speech_unclear" } }),
  );
  await page.goto("/ask");
  const categories = page.getByRole("group", { name: "Recommend" });
  const speak = page.getByRole("button", { name: "Speak", exact: true });
  await expect(speak).toBeEnabled();
  const before = (await categories.boundingBox())!;
  await speak.click();
  const alert = page.getByRole("alert").filter({ hasText: "Nothing was heard. Try again." });
  await expect(alert).toBeVisible();
  const after = (await categories.boundingBox())!;
  expect(after.y).toBeCloseTo(before.y, 0);
  expect(after.height).toBeCloseTo(before.height, 0);
  await page.getByRole("textbox", { name: "What are you in the mood for?" }).fill("Something calm");
  await expect(alert).toBeHidden();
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
