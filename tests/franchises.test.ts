import assert from "node:assert/strict";
import test from "node:test";
import type { FranchiseDetail, FranchisePart, Movie } from "@foxytail/contracts";
import {
  franchiseContinues,
  franchiseDiscoverItem,
  nextPart,
  orderedGroups,
  partState,
  partTitle,
} from "../packages/features/src/franchises.ts";

function movie(watched: boolean, available = 1): Movie {
  return {
    id: `movie-${watched}-${available}`,
    libraryId: "films",
    title: "Owned",
    year: 1977,
    externalIds: {},
    protected: false,
    editionCount: 1,
    versionCount: 1,
    availableCount: available,
    watched,
    favorite: false,
    watchlisted: false,
    genres: [],
  };
}

function part(key: string, overrides: Partial<FranchisePart> = {}): FranchisePart {
  return {
    key,
    entity: key.startsWith("tv:") ? "tv" : "movie",
    providerId: key.split(":")[1]!,
    title: key,
    releaseDate: "2000-01-01",
    movie: null,
    series: null,
    request: null,
    ...overrides,
  };
}

const detail: FranchiseDetail = {
  franchise: {
    id: "collection-10",
    kind: "collection",
    name: "Saga",
    partCount: 4,
    movieCount: 4,
    seriesCount: 0,
    ownedCount: 2,
    watchedCount: 1,
    started: true,
  },
  parts: [
    part("movie:1", { movie: movie(true) }),
    part("movie:2", { movie: movie(false) }),
    part("movie:3", { request: { id: "request", status: "monitoring", languages: [] } }),
    part("movie:4", { releaseDate: "2999-01-01" }),
  ],
  orders: [
    {
      key: "release",
      label: "Release",
      groups: [{ label: null, parts: ["movie:1", "movie:2", "movie:3", "movie:4"] }],
    },
    {
      key: "story",
      label: "Story",
      groups: [
        { label: "Before", parts: ["movie:3", "movie:2"] },
        { label: "After", parts: ["movie:1"] },
      ],
    },
  ],
  related: [],
  autoRequest: { enabled: false, requested: 0 },
};

test("watch orders resolve parts, filter owned titles and pick the next title", () => {
  assert.deepEqual(
    orderedGroups(detail, "story").map((group) => [group.label, group.parts.map((p) => p.key)]),
    [
      ["Before", ["movie:3", "movie:2"]],
      ["After", ["movie:1"]],
    ],
  );
  assert.deepEqual(
    orderedGroups(detail, "story", true).map((group) => group.parts.map((p) => p.key)),
    [["movie:2"], ["movie:1"]],
  );
  assert.deepEqual(
    orderedGroups(detail, "unknown")[0]!.parts.map((p) => p.key),
    ["movie:1", "movie:2", "movie:3", "movie:4"],
  );
  assert.equal(nextPart(orderedGroups(detail, "release"))?.key, "movie:2");
});

test("part states describe library, request and release status", () => {
  assert.deepEqual(detail.parts.map(partState), ["watched", "owned", "requested", "upcoming"]);
  assert.equal(partState(part("movie:5", { movie: movie(false, 0) })), "unavailable");
  assert.equal(partState(part("movie:6")), "missing");
  const series = {
    id: "series",
    libraryId: "shows",
    title: "Show",
    kind: "series",
    protected: false,
    externalIds: {},
    episodeCount: 4,
    availableCount: 4,
    watchedCount: 2,
    favorite: false,
    watchlisted: false,
    followed: false,
    genres: [],
  };
  assert.equal(partState(part("tv:7", { series })), "started");
  assert.equal(partState(part("tv:7", { series: { ...series, watchedCount: 4 } })), "watched");
  const item = franchiseDiscoverItem(part("tv:7", { title: "Show", releaseDate: "2019-11-12" }));
  assert.equal(item.kind, "series");
  assert.equal(item.entity, "tv");
  assert.equal(item.year, 2019);
});

test("a franchise continues while owned titles are unwatched", () => {
  assert.equal(franchiseContinues(detail.franchise), true);
  assert.equal(franchiseContinues({ ...detail.franchise, watchedCount: 2 }), false);
});

test("only owned parts link to a library title", () => {
  assert.deepEqual(partTitle(detail.parts[1]!), { type: "movie", id: "movie-false-1" });
  assert.equal(partTitle(detail.parts[2]!), null);
});
