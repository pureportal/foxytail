import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, type Api } from "../packages/sdk/src/index.ts";
import { RecommendationConversation } from "../packages/features/src/recommendation-conversation.ts";
import {
  askRecommendations,
  previousTurns,
  recommendationCategories,
  recommendationCreator,
  recommendationPlayable,
  recommendationTarget,
  recommendationTracks,
  type RecommendationTurn,
  type RecommendedTitle,
} from "../packages/features/src/recommendations.ts";

function pick(title: string, owned = false): RecommendedTitle {
  return {
    title,
    year: 2010,
    kind: "movie",
    creator: null,
    reason: "Fits.",
    movie: owned
      ? {
          id: `movie-${title}`,
          library_id: "films",
          title,
          year: 2010,
          external_ids: {},
          protected: false,
          edition_count: 1,
          version_count: 1,
          available_count: 1,
          watched: false,
          favorite: false,
          genres: [],
        }
      : null,
    series: null,
    book: null,
    track: null,
    discover: null,
  };
}

function discover(id: string) {
  return {
    id,
    entity: "movie",
    kind: "movie",
    title: "Arrival",
    original_title: null,
    creators: [],
    format: null,
    year: 2016,
    release_date: null,
    overview: null,
    rating: null,
    votes: 0,
    poster: null,
    backdrop: null,
    genres: [],
    original_language: null,
    in_library: false,
    request: null,
    library_languages: [],
  } as RecommendedTitle["discover"];
}

function api(responses: unknown[], calls: unknown[][]) {
  const value = {
    request: async (...args: unknown[]) => {
      calls.push(args);
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next;
    },
    sessionClient: () => value,
  };
  return value as unknown as Api;
}

test("recommendations poll until answered and send earlier turns", async () => {
  const calls: unknown[][] = [];
  const answer = { intro: "", picks: [pick("Inception", true)], sources: [], integration_id: null };
  const earlier: RecommendationTurn[] = [
    { question: "Old", kind: "any", state: "failed", error: "No" },
    {
      question: "Sci-fi",
      kind: "movie",
      state: "done",
      answer: { ...answer, picks: [pick("Dune"), pick("Arrival")] },
    },
  ];
  const result = await askRecommendations(
    api(
      [
        { id: "r", state: "running" },
        { id: "r", state: "running" },
        { id: "r", state: "done", answer },
      ],
      calls,
    ),
    "Lighter",
    "any",
    "de-DE",
    earlier,
    () => true,
    async () => undefined,
  );
  assert.deepEqual(result, { question: "Lighter", kind: "any", state: "done", answer });
  assert.deepEqual(calls[0], [
    "/api/v1/recommendations",
    "POST",
    {
      question: "Lighter",
      kind: "any",
      language: "de-DE",
      previous: [{ question: "Sci-fi", titles: ["Dune", "Arrival"] }],
    },
    undefined,
  ]);
  assert.equal(calls.length, 3);
  assert.deepEqual(recommendationTarget(answer.picks[0]!), {
    type: "movie",
    id: "movie-Inception",
  });
  assert.equal(recommendationTarget(pick("Dune")), null);
});

test("recommendation failures become readable messages and stale answers are dropped", async () => {
  const failed = await askRecommendations(
    api([{ id: "r", state: "failed", error: "recommendation_empty" }], []),
    "?",
    "any",
    "en",
    [],
    () => true,
  );
  assert.equal(failed?.state, "failed");
  assert.match(failed!.error!, /No titles found/);
  const unavailable = await askRecommendations(
    api([new ApiError("assistant_unavailable", 409)], []),
    "Comedy",
    "any",
    "en",
    [],
    () => true,
  );
  assert.match(unavailable!.error!, /not set up/);
  let current = true;
  const stale = await askRecommendations(
    api([{ id: "r", state: "running" }], []),
    "Comedy",
    "any",
    "en",
    [],
    () => current,
    async () => {
      current = false;
    },
  );
  assert.equal(stale, null);
  const many = Array.from({ length: 6 }, (_, index) => ({
    question: `Q${index}`,
    kind: "any" as const,
    state: "done" as const,
    answer: { intro: "", picks: [], sources: [], integration_id: null },
  }));
  assert.deepEqual(
    previousTurns(many).map((turn) => turn.question),
    ["Q2", "Q3", "Q4", "Q5"],
  );
});

test("recommendation categories cover every kind with their own suggestions", () => {
  assert.deepEqual(
    recommendationCategories.map((category) => category.kind),
    ["any", "movie", "anime_movie", "series", "anime_series", "book", "song", "playlist"],
  );
  const starters = recommendationCategories.flatMap((category) => category.starters);
  assert.ok(recommendationCategories.every((category) => category.starters.length > 0));
  const movie = recommendationCategories.find((category) => category.kind === "movie")!;
  assert.ok(!movie.starters.some((starter) => /series|book|song/i.test(starter)));
  assert.ok(starters.includes("A manga to start"));
});

test("songs open their album and feed playlists", () => {
  const song: RecommendedTitle = {
    ...pick("Hurt"),
    kind: "song",
    creator: "Someone else",
    track: { id: "track-1", release_id: "album-1", artists: ["Johnny Cash"], artwork: null },
  };
  assert.deepEqual(recommendationTarget(song), { type: "release", id: "album-1" });
  assert.equal(recommendationCreator(song), "Johnny Cash");
  assert.equal(recommendationPlayable(song), true);
  assert.deepEqual(
    recommendationTracks({
      intro: "",
      picks: [song, pick("Dune")],
      sources: [],
      integration_id: null,
    }),
    ["track-1"],
  );
});

test("a conversation keeps turns, follow-up kinds and request state in one place", async () => {
  const calls: unknown[][] = [];
  const answer = {
    intro: "",
    picks: [pick("Inception", true), { ...pick("Arrival"), discover: discover("329865") }],
    sources: [],
    integration_id: "tmdb",
  };
  const conversation = new RecommendationConversation(
    api(
      [
        { id: "a", state: "done", answer },
        { id: "b", state: "done", answer },
      ],
      calls,
    ),
    "en",
  );
  const updates: unknown[] = [];
  conversation.subscribe(() => updates.push(conversation.getSnapshot()));
  conversation.choose("anime_movie");
  conversation.ask("  Calm  ");
  conversation.ask("Ignored while busy");
  assert.equal(conversation.getSnapshot().busy, true);
  await new Promise((resolve) => setTimeout(resolve));
  const [owned, missing] = conversation.getSnapshot().turns[0]!.answer!.picks;
  assert.equal(conversation.action(owned!, true), "play");
  assert.equal(conversation.action(missing!, true), "request");
  assert.equal(conversation.action(missing!, false), "unavailable");
  conversation.markRequested(missing!);
  assert.equal(conversation.action(missing!, true), "requested");
  conversation.ask("Shorter", "series");
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual(
    conversation.getSnapshot().turns.map((turn) => [turn.question, turn.kind, turn.state]),
    [
      ["Calm", "anime_movie", "done"],
      ["Shorter", "series", "done"],
    ],
  );
  assert.equal((calls[1]![2] as { kind: string }).kind, "series");
  conversation.reset();
  assert.deepEqual(conversation.getSnapshot().turns, []);
  assert.ok(updates.length > 0);
});
