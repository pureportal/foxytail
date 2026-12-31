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
    submissionPending: false,
    automaticAcquisition: true,
    release: { date: "2007-05-01", homeDate: "2007-09-01" },
    activity: {
      searching: false,
      lastSearch: {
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
    lastSearch: { found: 5, usable, rejected: 5 - usable, reason: null },
  }) as unknown as MediaRequest["activity"];

test("a release choice is offered once automatic search found nothing usable", () => {
  assert.equal(offersReleaseChoice(request(), now), true);
  assert.equal(offersReleaseChoice(request({ activity: searched(2) }), now), false);
  for (const monitorError of [
    "automatic_identity_review",
    "assistant_limited",
    "assistant_unavailable",
  ])
    assert.equal(
      offersReleaseChoice(request({ activity: { ...searched(2)!, monitorError } }), now),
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
    automaticAcquisition: false,
    activity: { ...searched(2)!, searching: true },
  };
  assert.equal(offersReleaseChoice(request(manual), now), true);
  assert.equal(
    offersReleaseChoice(
      request({ ...manual, release: { date: "2027-01-16", homeDate: null } }),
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
  assert.equal(offersReleaseChoice(request({ submissionPending: true }), now), false);
  assert.equal(offersReleaseChoice(request({ status: "downloading" }), now), false);
  assert.equal(
    offersReleaseChoice(request({ release: { date: "2027-01-16", homeDate: null } }), now),
    false,
  );
});

test("a pending submission reopens only for the admin who started it", () => {
  assert.equal(
    offersReleaseChoice(
      request({ submissionPending: true, submissionOperationId: "operation" }),
      now,
    ),
    true,
  );
  assert.equal(
    offersReleaseChoice(
      request({ submissionPending: true, submissionOperationId: "operation", status: "selected" }),
      now,
    ),
    false,
  );
});

test("release searches stay selectable for a day", () => {
  const search = (expiresAt: string) =>
    ({
      id: "s",
      indexerId: "i",
      total: 1,
      loaded: 1,
      nextOffset: null,
      expiresAt,
    }) as const;
  assert.equal(releaseSearchFresh(search("2026-12-01T13:00:00Z"), now.getTime()), true);
  assert.equal(releaseSearchFresh(search("2026-12-01T11:00:00Z"), now.getTime()), false);
  assert.equal(releaseSearchFresh(null, now.getTime()), false);
});
