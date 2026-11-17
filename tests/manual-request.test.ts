import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { Api, ApiError } from "../packages/sdk/src/index.ts";
import { ManualRequestDraft } from "../packages/features/src/manual-request.ts";

type Input = { title: string; kind: string; scope: unknown; episode_numbers?: number[] };
function fixture(handler: (input: Input) => Promise<void> = async () => {}) {
  const calls: Input[] = [];
  const api = new Api("https://server.example", null, async (url, options) => {
    assert.equal(new URL(url).pathname, "/api/v1/requests");
    assert.equal(options.method, "POST");
    const input = JSON.parse(options.body as string);
    calls.push(input);
    await handler(input);
    return { ok: true, status: 200, json: async () => ({ id: "request", status: "monitoring" }) };
  });
  return { model: new ManualRequestDraft(api), calls };
}

test("manual television requests require explicit bounded season and episode numbers", async () => {
  const { model, calls } = fixture();
  model.setTitle("  Requested series  ");
  model.setKind("series");
  assert.equal(await model.submit(), false);
  for (const invalid of ["", "-1", "1001", "1.5", "1e2", "Infinity", "1x"]) {
    model.setSeason(invalid);
    model.setEpisode("3");
    assert.equal(model.getSnapshot().canSubmit, false);
  }
  model.setSeason("00");
  for (const invalid of ["", "0", "10001", "-1", "1.5", "1e2", "Infinity"]) {
    model.setEpisode(invalid);
    assert.equal(model.getSnapshot().canSubmit, false);
  }
  model.setEpisode("10000");
  assert.equal(await model.submit(), true);
  assert.deepEqual(calls, [
    {
      title: "Requested series",
      kind: "series",
      scope: { type: "episode", season: 0, episode: 10000 },
    },
  ]);
  assert.equal(model.getSnapshot().title, "");
  assert.equal(model.getSnapshot().season, "00");
  model.clear();
});

test("anime absolute numbering omits a season and switching to a movie omits episode drafts", async () => {
  const { model, calls } = fixture();
  model.setTitle("Anime");
  model.setKind("anime");
  model.setSeason("invalid");
  model.setEpisode("17");
  assert.equal(model.getSnapshot().scopeError, null);
  assert.equal(await model.submit(), true);
  assert.deepEqual(calls[0], {
    title: "Anime",
    kind: "anime",
    scope: { type: "absolute_episode", episode: 17 },
  });
  model.setTitle("Seasonal anime");
  model.setNumbering("season");
  assert.equal(model.getSnapshot().canSubmit, false);
  model.setSeason("2");
  assert.equal(await model.submit(), true);
  assert.deepEqual(calls[1].scope, { type: "episode", season: 2, episode: 17 });
  model.setKind("movie");
  model.setTitle("Film");
  assert.equal(await model.submit(), true);
  assert.deepEqual(calls[2], { title: "Film", kind: "movie", scope: { type: "title" } });
  model.clear();
});

test("a request quota error preserves all editable episode inputs", async () => {
  const { model } = fixture(async () => {
    throw new ApiError("request_quota_reached", 429);
  });
  model.setKind("series");
  model.setTitle("Keep this title");
  model.setSeason("3");
  model.setEpisode("7");
  assert.equal(await model.submit(), false);
  const state = model.getSnapshot();
  assert.equal(state.title, "Keep this title");
  assert.equal(state.season, "3");
  assert.equal(state.episode, "7");
  assert.match(state.error!, /request limit has been reached/);
  assert.equal(state.busy, false);
  assert.equal(state.canSubmit, true);
  model.setEpisode("8");
  assert.equal(model.getSnapshot().error, null);
  model.clear();
});

test("a pending request prevents duplicate submission and a retired draft ignores its result", async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { model, calls } = fixture(async () => held);
  model.setTitle("Held title");
  const pending = model.submit();
  await setImmediate();
  assert.equal(await model.submit(), false);
  model.setTitle("Changed while busy");
  assert.equal(model.getSnapshot().title, "Held title");
  model.clear();
  model.setTitle("New scope title");
  release();
  assert.equal(await pending, false);
  assert.equal(model.getSnapshot().title, "New scope title");
  assert.equal(model.getSnapshot().busy, false);
  assert.equal(calls.length, 1);
  model.clear();
});

test("a cleared draft can submit again and session failures reach the authentication owner", async () => {
  const { model, calls } = fixture();
  model.clear();
  model.setTitle("After cleanup");
  assert.equal(await model.submit(), true);
  assert.equal(calls.length, 1);
  model.clear();
  const rejected = fixture(async () => {
    throw new ApiError("session_changed", 409);
  });
  rejected.model.setTitle("Session changed");
  await assert.rejects(
    rejected.model.submit(),
    (error) => error instanceof ApiError && error.code === "session_changed",
  );
  assert.equal(rejected.model.getSnapshot().error, null);
  assert.equal(rejected.model.getSnapshot().busy, false);
  rejected.model.clear();
});

test("manual seasons capture noncontiguous ranges and preserve single episode drafts", async () => {
  const { model, calls } = fixture();
  model.setTitle("Season request");
  model.setKind("series");
  model.setSeason("0");
  model.setEpisode("7");
  model.setExtent("season");
  assert.equal(model.getSnapshot().canSubmit, false);
  model.setEpisodes(" 14, 1 - 3, 5 ");
  assert.equal(await model.submit(), true);
  assert.deepEqual(calls[0], {
    title: "Season request",
    kind: "series",
    scope: { type: "season", season: 0 },
    episode_numbers: [1, 2, 3, 5, 14],
  });
  model.setTitle("Episode request");
  model.setExtent("episode");
  assert.equal(await model.submit(), true);
  assert.deepEqual(calls[1], {
    title: "Episode request",
    kind: "series",
    scope: { type: "episode", season: 0, episode: 7 },
  });
  model.setKind("anime");
  model.setExtent("season");
  model.setTitle("Absolute anime");
  assert.equal(await model.submit(), true);
  assert.deepEqual(calls[2], {
    title: "Absolute anime",
    kind: "anime",
    scope: { type: "absolute_episode", episode: 7 },
  });
  model.setNumbering("season");
  model.setTitle("Anime season");
  assert.equal(await model.submit(), true);
  assert.deepEqual(calls[3]?.episode_numbers, [1, 2, 3, 5, 14]);
  model.clear();
  assert.equal(model.getSnapshot().episodes, "");
  assert.equal(model.getSnapshot().extent, "episode");
});

test("manual seasons reject ambiguous, duplicate, oversized and out of range lists", () => {
  const { model } = fixture();
  model.setTitle("Bounded season");
  model.setKind("series");
  model.setSeason("2");
  model.setExtent("season");
  for (const invalid of [
    "",
    "0",
    "10001",
    "-1",
    "1.5",
    "1e2",
    "3-1",
    "1,",
    "1,,2",
    "1-3,3",
    "1-2-3",
    "1,01",
    "1-10001",
    "1 ".repeat(30001),
  ]) {
    model.setEpisodes(invalid);
    assert.equal(model.getSnapshot().canSubmit, false, invalid.slice(0, 30));
  }
  model.setEpisodes("1-10000");
  assert.equal(model.getSnapshot().episodeNumbers.length, 10000);
  assert.equal(model.getSnapshot().canSubmit, true);
  model.clear();
});

test("conflicting season definitions preserve the complete draft for recovery", async () => {
  const { model } = fixture(async () => {
    throw new ApiError("request_episodes_changed", 409);
  });
  model.setTitle("Existing season");
  model.setKind("series");
  model.setSeason("1");
  model.setExtent("season");
  model.setEpisodes("1-12");
  assert.equal(await model.submit(), false);
  assert.equal(model.getSnapshot().episodes, "1-12");
  assert.equal(model.getSnapshot().title, "Existing season");
  assert.match(model.getSnapshot().error!, /different episode list/);
  model.clear();
});

test("manual book requests name at least one language", async () => {
  const { model, calls } = fixture();
  model.setTitle("Der Wüstenplanet");
  model.setKind("book");
  assert.equal(model.getSnapshot().canSubmit, false);
  model.setLanguages(["de", "en"]);
  assert.equal(await model.submit(), true);
  assert.deepEqual(calls, [
    {
      title: "Der Wüstenplanet",
      kind: "book",
      scope: { type: "title" },
      languages: ["de", "en"],
    },
  ]);
  model.clear();
});
