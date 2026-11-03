import assert from "node:assert/strict";
import test from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { AcquisitionImport } from "../packages/features/src/acquisition-import.ts";
import { releasePolicy, releasePolicyDraft } from "../packages/features/src/release-policy.ts";
import type { ImportReview } from "@foxytail/contracts";

const reply = (value: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => value,
});
function review(numbering: "season" | "absolute" | null = "season"): ImportReview {
  return {
    acquisition_id: "acquisition",
    library_id: "library",
    request_id: "request",
    title: "Reviewed media",
    scope: { type: "season", season: 1 },
    manifest_hash: "a".repeat(64),
    episode_numbering: numbering,
    episodes: [],
    can_reinspect: true,
    files: [7, 12].map((file_index, index) => ({
      file_index,
      path: `Episode ${index + 1}.mkv`,
      fingerprint: "f".repeat(64),
      subtitles: [],
      claims: {
        title: `Episode ${index + 1}`,
        duration: 120,
        external_ids: {},
        season: 1,
        episodes: [index + 1],
        absolute_episodes: [index + 21],
      },
    })),
  };
}

test("manifest-bound import uses reviewed indices, selected coverage and explicit confirmation", async () => {
  for (const numbering of ["season", "absolute", null] as const) {
    const writes: unknown[] = [];
    const api = new Api("", null, async (url, options) => {
      if (options.method === "GET") return reply(review(numbering));
      assert.equal(url, "/api/v1/integrations/service/action");
      writes.push(JSON.parse(options.body as string));
      return reply({});
    });
    const model = new AcquisitionImport(api, "service", "download");
    await model.load();
    assert.equal(model.getSnapshot().files[0]!.episodes, numbering === "absolute" ? "21" : "1");
    model.confirm(true);
    model.edit(12, { selected: false });
    assert.equal(model.getSnapshot().confirmed, false);
    await assert.rejects(model.submit("library"), /Confirm the identity/);
    model.confirm(true);
    assert.equal(await model.submit("library"), true);
    assert.deepEqual(writes, [
      {
        action: "import",
        nzo_id: "download",
        library_id: "library",
        confirmation: {
          manifest_hash: "a".repeat(64),
          identity_confirmed: true,
          files: [
            {
              file_index: 7,
              season: numbering === "season" ? 1 : null,
              episodes: numbering === "absolute" ? [21] : numbering === "season" ? [1] : [],
            },
          ],
        },
      },
    ]);
    assert.equal(model.getSnapshot().review, null);
    assert.equal(model.getSnapshot().busy, false);
  }
});

test("filename hints prefill review without changing claims or bypassing confirmation", async () => {
  for (const numbering of ["season", "absolute"] as const) {
    const value = review(numbering);
    value.files = [value.files[0]!];
    value.files[0]!.claims.season = null;
    value.files[0]!.claims.episodes = [];
    value.files[0]!.claims.absolute_episodes = [];
    value.files[0]!.numbering_hint = {
      season: numbering === "season" ? 2 : null,
      episodes: numbering === "season" ? [3, 4] : [],
      absolute_episodes: numbering === "absolute" ? [12, 13] : [],
    };
    const writes: unknown[] = [];
    const api = new Api("", null, async (_url, options) => {
      if (options.method === "GET") return reply(value);
      writes.push(JSON.parse(options.body!));
      return reply({});
    });
    const model = new AcquisitionImport(api, "service", "download");
    await model.load();
    assert.equal(model.getSnapshot().files[0]!.episodes, numbering === "season" ? "3,4" : "12,13");
    assert.equal(model.getSnapshot().files[0]!.season, numbering === "season" ? "2" : "1");
    assert.equal(model.getSnapshot().confirmed, false);
    await assert.rejects(model.submit("library"), /Confirm the identity/);
    assert.equal(writes.length, 0);
    model.confirm(true);
    assert.equal(await model.submit("library"), true);
    assert.deepEqual(value.files[0]!.claims.episodes, []);
    assert.deepEqual(value.files[0]!.claims.absolute_episodes, []);
  }
});

test("invalid or overlapping coverage cannot start an import", async () => {
  let posts = 0;
  const api = new Api("", null, async (_url, options) => {
    if (options.method === "POST") posts++;
    return reply(review());
  });
  const model = new AcquisitionImport(api, "service", "download");
  await model.load();
  for (const value of ["", "0", "-1", "1,1", "1, 2.5", "10001", "1,2,"]) {
    model.edit(7, { episodes: value });
    model.confirm(true);
    await assert.rejects(model.submit("library"));
  }
  model.edit(7, { episodes: "2" });
  model.confirm(true);
  await assert.rejects(model.submit("library"), /only once/);
  model.edit(7, { season: "1001", episodes: "1" });
  model.confirm(true);
  await assert.rejects(model.submit("library"), /season/);
  assert.equal(posts, 0);
});

test("a reviewed manifest cannot switch its destination library", async () => {
  let posts = 0;
  const api = new Api("", null, async (_url, options) => {
    if (options.method === "POST") posts++;
    return reply(review());
  });
  const model = new AcquisitionImport(api, "service", "download");
  await model.load();
  model.confirm(true);
  await assert.rejects(model.submit("another-library"), /reviewed import library/);
  assert.equal(posts, 0);
});

test("mixed season files retain selected coordinates and invalidate confirmation after selection changes", async () => {
  const value = review();
  value.files = [value.files[0]!];
  value.files[0]!.episode_members = [
    { season: 1, number: 12, absolute_number: 12 },
    { season: 2, number: 1, absolute_number: 13 },
  ];
  const writes: unknown[] = [];
  const api = new Api("", null, async (_url, options) => {
    if (options.method === "GET") return reply(value);
    writes.push(JSON.parse(options.body!));
    return reply({});
  });
  const model = new AcquisitionImport(api, "service", "download");
  await model.load();
  model.confirm(true);
  const members = model.getSnapshot().files[0]!.members!;
  model.edit(7, {
    members: members.map((member, index) => ({ ...member, selected: index === 1 })),
  });
  assert.equal(model.getSnapshot().confirmed, false);
  model.confirm(true);
  await model.submit("library");
  assert.deepEqual((writes[0] as { confirmation: { files: unknown[] } }).confirmation.files, [
    {
      file_index: 7,
      season: null,
      episodes: [],
      members: [{ season: 2, number: 1, absolute_number: 13 }],
    },
  ]);
});

test("reinspection discards approvals after the action succeeds and respects running or closed reviews", async () => {
  let finish!: (value: ReturnType<typeof reply>) => void;
  const writes: unknown[] = [];
  const api = new Api("", null, async (_url, options) => {
    if (options.method === "GET") return reply(review());
    writes.push(JSON.parse(options.body!));
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const model = new AcquisitionImport(api, "service", "download");
  await model.load();
  model.confirm(true);
  const first = model.reinspect();
  assert.equal(await model.reinspect(), false);
  finish(reply({ error: "import_reinspection_locked" }, 409));
  await assert.rejects(first, { code: "import_reinspection_locked" });
  assert.equal(model.getSnapshot().confirmed, true);
  const next = model.reinspect();
  finish(reply({}));
  assert.equal(await next, true);
  assert.equal(model.getSnapshot().review, null);
  assert.equal(model.getSnapshot().confirmed, false);
  assert.deepEqual(writes, [
    { action: "reinspect", nzo_id: "download" },
    { action: "reinspect", nzo_id: "download" },
  ]);
});

test("late import reviews and writes cannot restore a closed or replaced review", async () => {
  let accept!: (value: ReturnType<typeof reply>) => void;
  let calls = 0;
  const api = new Api("", null, async (_url, options) => {
    if (++calls === 1 || options.method === "POST")
      return new Promise((resolve) => {
        accept = resolve;
      });
    return reply({ ...review(), title: "Current review" });
  });
  const model = new AcquisitionImport(api, "service", "download");
  const first = model.load();
  const second = await model.load();
  assert.equal(second!.title, "Current review");
  accept(reply(review()));
  assert.equal(await first, null);
  assert.equal(model.getSnapshot().review!.title, "Current review");
  model.confirm(true);
  const write = model.submit("library");
  model.clear();
  accept(reply({}));
  assert.equal(await write, false);
  assert.equal(model.getSnapshot().review, null);
  assert.equal(model.getSnapshot().busy, false);
});

test("an import rejection retains edits for recovery and serializes duplicate confirmation", async () => {
  let finish!: (value: ReturnType<typeof reply>) => void;
  let posts = 0;
  const api = new Api("", null, async (_url, options) => {
    if (options.method === "GET") return reply(review());
    posts++;
    if (posts === 1) return reply({ error: "import_manifest_changed" }, 409);
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const model = new AcquisitionImport(api, "service", "download");
  await model.load();
  model.confirm(true);
  await assert.rejects(model.submit("library"), { code: "import_manifest_changed" });
  assert.equal(model.getSnapshot().confirmed, true);
  const write = model.submit("library");
  assert.equal(await model.submit("library"), false);
  assert.equal(posts, 2);
  finish(reply({}));
  assert.equal(await write, true);
});

test("release preferences round-trip saved ranges and reject invalid numeric input", () => {
  const draft = {
    ...releasePolicyDraft(),
    minSize: "0.5",
    maxSize: "200",
    format: "flac" as const,
    required: "album, studio edition",
    excluded: "sample",
    groups: "TEAM, GROUP",
    language: " en ",
  };
  const policy = releasePolicy(draft);
  assert.equal(policy.min_size, 524288);
  assert.deepEqual(policy.required_words, ["album", "studio edition"]);
  assert.deepEqual(releasePolicy(releasePolicyDraft(policy)), policy);
  for (const value of ["0", "-1", "NaN", "Infinity", "1e50", "1x"])
    assert.throws(() => releasePolicy({ ...draft, minSize: value }));
  assert.throws(() => releasePolicy({ ...draft, minSize: "201" }), /Maximum size/);
});
