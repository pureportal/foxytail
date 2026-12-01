import assert from "node:assert/strict";
import test from "node:test";
import { clockLabel, endsAtLabel } from "../packages/features/src/title-details.ts";
import { titleCategory } from "../packages/features/src/title-filters.ts";

const now = new Date(2026, 10, 30, 20, 0);
const at = (hours: number, minutes: number) => clockLabel(new Date(2026, 10, 30, hours, minutes));

test("the end time counts from now over the full duration", () => {
  assert.equal(endsAtLabel(95 * 60, null, now), `Ends at ${at(21, 35)}`);
});

test("the end time counts only what is left of a started movie", () => {
  assert.equal(
    endsAtLabel(95 * 60, { position: 3600, duration: 6000 }, now),
    `Ends at ${at(20, 40)}`,
  );
});

test("no end time is shown without a duration", () => {
  assert.equal(endsAtLabel(0, null, now), "");
});

test("only known title categories are accepted from a route", () => {
  assert.equal(titleCategory("adult"), "adult");
  assert.equal(titleCategory("anime"), "anime");
  assert.equal(titleCategory("hentai"), "");
  assert.equal(titleCategory(null), "");
});
