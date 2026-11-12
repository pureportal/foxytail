import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, type Api } from "../packages/sdk/src/index.ts";
import {
  askRecommendations,
  previousTurns,
  recommendationTarget,
  type RecommendationTurn,
  type RecommendedTitle,
} from "../packages/features/src/recommendations.ts";

function pick(title: string, owned = false): RecommendedTitle {
  return {
    title,
    year: 2010,
    kind: "movie",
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
    discover: null,
  };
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
