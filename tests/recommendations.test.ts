import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, type Api } from "../packages/sdk/src/index.ts";
import { discoverKey } from "../packages/features/src/discover-requested.ts";
import {
  RecommendationConversation,
  recommendationAction,
} from "../packages/features/src/recommendation-conversation.ts";
import {
  askRecommendations,
  previousTurns,
  recommendationCategories,
  recommendationCreator,
  recommendationPlayable,
  recommendationTarget,
  recommendationTracks,
  turnQuestion,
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
          libraryId: "films",
          title,
          year: 2010,
          externalIds: {},
          protected: false,
          editionCount: 1,
          versionCount: 1,
          availableCount: 1,
          watched: false,
          favorite: false,
          watchlisted: false,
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
  const answer = {
    understood: null,
    intro: "",
    picks: [pick("Inception", true)],
    sources: [],
    integration_id: null,
  };
  const earlier: RecommendationTurn[] = [
    { question: "Old", spoken: false, kind: "any", state: "failed", error: "No" },
    {
      question: "Sci-fi",
      spoken: false,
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
    false,
    "any",
    "de-DE",
    earlier,
    () => true,
    async () => undefined,
  );
  assert.deepEqual(result, {
    question: "Lighter",
    spoken: false,
    kind: "any",
    state: "done",
    answer,
  });
  assert.deepEqual(calls[0], [
    "/api/v1/recommendations",
    "POST",
    {
      question: "Lighter",
      kind: "any",
      language: "de-DE",
      previous: [{ question: "Sci-fi", titles: ["Dune", "Arrival"] }],
      spoken: false,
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
    false,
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
    false,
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
    false,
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
    spoken: false,
    kind: "any" as const,
    state: "done" as const,
    answer: { understood: null, intro: "", picks: [], sources: [], integration_id: null },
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
    track: { id: "track-1", releaseId: "album-1", artists: ["Johnny Cash"], artwork: null },
  };
  assert.deepEqual(recommendationTarget(song), { type: "release", id: "album-1" });
  assert.equal(recommendationCreator(song), "Johnny Cash");
  assert.equal(recommendationPlayable(song), true);
  assert.deepEqual(
    recommendationTracks({
      understood: null,
      intro: "",
      picks: [song, pick("Dune")],
      sources: [],
      integrationId: null,
    }),
    ["track-1"],
  );
});

test("a conversation keeps turns, follow-up kinds and request state in one place", async () => {
  const calls: unknown[][] = [];
  const answer = {
    understood: null,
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
  const nothing = new Set<string>();
  assert.equal(recommendationAction(owned!, true, nothing), "play");
  assert.equal(recommendationAction(missing!, true, nothing), "request");
  assert.equal(recommendationAction(missing!, false, nothing), "unavailable");
  const requested = new Set([discoverKey(missing!.discover!)]);
  assert.equal(recommendationAction(missing!, true, requested), "requested");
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

test("spoken questions show and carry forward the request the assistant understood", async () => {
  const calls: unknown[][] = [];
  const answer = {
    understood: "A nice horror movie with some fun",
    intro: "",
    picks: [pick("Tucker and Dale vs. Evil")],
    sources: [],
    integration_id: null,
  };
  const conversation = new RecommendationConversation(
    api(
      [
        { id: "a", state: "done", answer },
        { id: "b", state: "done", answer: { ...answer, understood: null } },
      ],
      calls,
    ),
    "en",
  );
  conversation.ask("A nice horror smoothie with some run", "movie", true);
  await new Promise((resolve) => setTimeout(resolve));
  const [first] = conversation.getSnapshot().turns;
  assert.equal(first!.spoken, true);
  assert.equal(first!.question, "A nice horror smoothie with some run");
  assert.equal(turnQuestion(first!), "A nice horror movie with some fun");
  assert.equal((calls[0]![2] as { spoken: boolean }).spoken, true);
  conversation.ask("Shorter");
  await new Promise((resolve) => setTimeout(resolve));
  assert.deepEqual(calls[1]![2], {
    question: "Shorter",
    kind: "any",
    language: "en",
    previous: [
      { question: "A nice horror movie with some fun", titles: ["Tucker and Dale vs. Evil"] },
    ],
    spoken: false,
  });
});
