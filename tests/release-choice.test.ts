import type { MediaRequest } from "@foxytail/contracts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  offersReleaseChoice,
  releaseSearchFresh,
} from "../packages/features/src/release-choice.ts";

const now = new Date("2026-12-01T12:00:00Z");

const request = (change: Partial<MediaRequest> = {}) =>
  ({
    id: "request",
    kind: "movie",
    status: "monitoring",
    reason: null,
    submission_pending: false,
    automatic_acquisition: true,
    release: { date: "2007-05-01", home_date: "2007-09-01" },
    activity: {
      searching: false,
      last_search: {
        found: 5,
        usable: 0,
        rejected: 5,
        reason: "below_fallback_resolution",
      },
    },
    ...change,
  }) as unknown as MediaRequest;

const searched = (usable: number) =>
  ({
    searching: false,
    last_search: { found: 5, usable, rejected: 5 - usable, reason: null },
  }) as unknown as MediaRequest["activity"];

test("a release choice is offered once automatic search found nothing usable", () => {
  assert.equal(offersReleaseChoice(request(), now), true);
  assert.equal(offersReleaseChoice(request({ activity: searched(2) }), now), false);
  assert.equal(
    offersReleaseChoice(
      request({
        activity: { ...searched(2)!, monitor_error: "automatic_identity_review" },
      }),
      now,
    ),
    true,
  );
  assert.equal(offersReleaseChoice(request({ activity: null }), now), true);
  assert.equal(
    offersReleaseChoice(
      request({ activity: searched(2), reason: "automatic_identity_review" }),
      now,
    ),
    false,
  );
});

test("a release choice is always offered when nothing downloads automatically", () => {
  const manual = {
    automatic_acquisition: false,
    activity: { ...searched(2)!, searching: true },
  };
  assert.equal(offersReleaseChoice(request(manual), now), true);
  assert.equal(
    offersReleaseChoice(
      request({ ...manual, release: { date: "2027-01-16", home_date: null } }),
      now,
    ),
    true,
  );
  assert.equal(offersReleaseChoice(request({ ...manual, status: "downloading" }), now), false);
  assert.equal(
    offersReleaseChoice(
      request({
        ...manual,
        activity: null,
        reason: "library_folder_unavailable",
      }),
      now,
    ),
    true,
  );
});

test("no release choice while automation is still working or nothing can be chosen", () => {
  assert.equal(
    offersReleaseChoice(request({ activity: { ...searched(0)!, searching: true } }), now),
    false,
  );
  assert.equal(offersReleaseChoice(request({ submission_pending: true }), now), false);
  assert.equal(offersReleaseChoice(request({ status: "downloading" }), now), false);
  assert.equal(
    offersReleaseChoice(request({ release: { date: "2027-01-16", home_date: null } }), now),
    false,
  );
});

test("release searches stay selectable for a day", () => {
  const search = (expires_at: string) =>
    ({
      id: "s",
      indexer_id: "i",
      total: 1,
      loaded: 1,
      next_offset: null,
      expires_at,
    }) as const;
  assert.equal(releaseSearchFresh(search("2026-12-01T13:00:00Z"), now.getTime()), true);
  assert.equal(releaseSearchFresh(search("2026-12-01T11:00:00Z"), now.getTime()), false);
  assert.equal(releaseSearchFresh(null, now.getTime()), false);
});
