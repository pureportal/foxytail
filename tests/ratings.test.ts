import assert from "node:assert/strict";
import test from "node:test";
import {
  combinedRating,
  ratingBadge,
  ratingSourceLabel,
  ratingText,
  type TitleRating,
} from "../packages/features/src/ratings.ts";

const ratings: TitleRating[] = [
  { source: "tmdb", value: 8.2, scale: 10 },
  { source: "imdb", value: 8.7, scale: 10 },
  { source: "rotten_tomatoes", value: 83, scale: 100 },
  { source: "metacritic", value: 73, scale: 100 },
  { source: "letterboxd", value: 4.2, scale: 5 },
];

const close = (actual: number | null, expected: number) =>
  assert.ok(actual !== null && Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test("combined ratings normalize every source to ten and split critics from audiences", () => {
  close(combinedRating(ratings, "median"), 8.3);
  close(combinedRating(ratings, "critics"), 7.8);
  close(combinedRating(ratings, "audience"), 8.4);
  assert.equal(combinedRating([], "median"), null);
  assert.equal(combinedRating([{ source: "imdb", value: 7, scale: 10 }], "critics"), null);
});

test("ratings display in each source's own format", () => {
  assert.equal(ratingText({ source: "rotten_tomatoes", value: 92, scale: 100 }), "92%");
  assert.equal(ratingText({ source: "rotten_tomatoes_audience", value: 85.4, scale: 100 }), "85%");
  assert.equal(ratingText({ source: "metacritic", value: 73, scale: 100 }), "73");
  assert.equal(ratingText({ source: "imdb", value: 8, scale: 10 }), "8.0");
  assert.equal(ratingText({ source: "letterboxd", value: 4.25, scale: 5 }), "4.3/5");
  assert.equal(ratingText({ source: "rogerebert", value: 3.5, scale: 4 }), "3.5/4");
  assert.equal(ratingSourceLabel("myanimelist"), "MyAnimeList");
  assert.equal(ratingSourceLabel("future_source"), "future_source");
});

test("poster badges follow the chosen score and stay empty without data", () => {
  assert.equal(ratingBadge(ratings, "median"), "8.3");
  assert.equal(ratingBadge(ratings, "critics"), "7.8");
  assert.equal(ratingBadge(ratings, "rotten_tomatoes"), "83%");
  assert.equal(ratingBadge(ratings, "trakt"), null);
  assert.equal(ratingBadge([], "median"), null);
});
