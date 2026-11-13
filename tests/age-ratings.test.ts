import assert from "node:assert/strict";
import test from "node:test";
import {
  allowedAge,
  canLowerRating,
  canRaiseRating,
  childAge,
} from "../packages/features/src/age-ratings.ts";

const today = new Date("2026-11-13T12:00:00Z");

test("a child's ratings follow their age until a parent bumps them", () => {
  assert.equal(childAge(2016, today), 10);
  assert.equal(allowedAge(2016, 0, today), 10);
  assert.equal(allowedAge(2016, 1, today), 12);
  assert.equal(allowedAge(2016, 2, today), 16);
  assert.equal(allowedAge(2016, -1, today), 6);
  assert.equal(allowedAge(2016, -2, today), 0);
});

test("bumps stop at the youngest and oldest rating", () => {
  assert.equal(canLowerRating(2016, -2, today), false);
  assert.equal(canRaiseRating(2016, 3, today), false);
  assert.equal(allowedAge(2016, 3, today), 18);
  assert.equal(canRaiseRating(2016, 0, today), true);
  assert.equal(canLowerRating(2026, 0, today), false);
  assert.equal(allowedAge(2012, -1, today), 12);
});
