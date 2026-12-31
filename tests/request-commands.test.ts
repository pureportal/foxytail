import type { MediaRequest } from "@foxytail/contracts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  requestDiscoverTarget,
  seriesDiscoverTarget,
} from "../packages/features/src/discover-targets.ts";
import { requestCommands } from "../packages/features/src/request-commands.ts";

const request = (change: Partial<MediaRequest> = {}): MediaRequest => ({
  id: "request",
  kind: "movie",
  title: "Quiet Harbor",
  provider: "tmdb:movie",
  externalId: "603",
  year: 2024,
  status: "monitoring",
  scope: { type: "title" },
  automatic: false,
  automaticAcquisition: false,
  protected: false,
  submissionPending: false,
  createdAt: "2026-12-01T12:00:00Z",
  updatedAt: "2026-12-01T12:00:00Z",
  ...change,
});

const keys = (change: Partial<MediaRequest>, admin: boolean) =>
  requestCommands(request(change), admin).map((command) => command.key);

test("only administrators decide about a request", () => {
  assert.deepEqual(keys({ status: "awaiting_approval" }, true), ["approve", "reject", "cancel"]);
  assert.deepEqual(keys({ status: "awaiting_approval" }, false), ["cancel"]);
});

test("a request offers its media once it is there and can no longer be cancelled", () => {
  const [open, ...rest] = requestCommands(request({ status: "available" }), false);
  assert.equal(open?.label, "View media");
  assert.deepEqual(rest, []);
  assert.equal(
    requestCommands(request({ status: "available", kind: "music" }), false)[0]?.label,
    "Open album",
  );
});

test("every state has at most one destructive command and it comes last", () => {
  for (const status of ["awaiting_approval", "monitoring", "needs_attention", "available"])
    for (const reason of [null, "import_identity_review", "import_failed", "download_failed"]) {
      const commands = requestCommands(request({ status, reason }), true);
      const destructive = commands.filter((command) => command.danger);
      assert.ok(destructive.length <= 1);
      if (destructive.length) assert.equal(commands.at(-1), destructive[0]);
      assert.equal(new Set(commands.map((command) => command.label)).size, commands.length);
    }
});

test("requests open the matching Discover title", () => {
  const film = requestDiscoverTarget(request());
  assert.equal(film?.kind, "movie");
  assert.equal(film?.item.id, "603");
  assert.equal(film?.item.entity, "movie");
  assert.deepEqual(film?.item.request, { id: "request", status: "monitoring" });
  const kind = (change: Partial<MediaRequest>) =>
    requestDiscoverTarget(request(change))?.kind ?? null;
  assert.equal(kind({ kind: "anime", provider: "tmdb:tv" }), "anime");
  assert.equal(kind({ kind: "manga", provider: "anilist:manga" }), "books");
  assert.equal(kind({ kind: "book", provider: "openlibrary:work" }), "books");
  assert.equal(kind({ kind: "music", provider: "musicbrainz:release-group" }), "music");
  assert.equal(kind({ protected: true }), "adult");
});

test("requests without a catalog title have nothing to open", () => {
  assert.equal(requestDiscoverTarget(request({ externalId: null })), null);
  assert.equal(requestDiscoverTarget(request({ provider: null })), null);
  assert.equal(requestDiscoverTarget(request({ provider: "tvdb:movie" })), null);
});

test("followed series open as a Discover series", () => {
  const target = seriesDiscoverTarget({ tmdbId: "1399", title: "Long Winter", poster: null });
  assert.equal(target.kind, "series");
  assert.equal(target.item.entity, "tv");
  assert.equal(target.item.id, "1399");
});
