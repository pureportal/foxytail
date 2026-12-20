import assert from "node:assert/strict";
import test from "node:test";
import { Api, ApiError, type FetchOptions } from "../packages/sdk/src/index.ts";
import type { MusicEntityMetadata } from "@foxytail/contracts";
import { MusicMetadata } from "../packages/features/src/music-metadata.ts";

function record(): MusicEntityMetadata {
  return {
    id: "release",
    kind: "release",
    revision: 4,
    sourceFields: {
      title: "Source album",
      edition: "First",
      label: "Source label",
      catalogNumber: null,
      year: 2026,
    },
    overrides: { label: "Edited label" },
    fields: {
      title: "Source album",
      edition: "First",
      label: "Edited label",
      catalogNumber: null,
      year: 2026,
    },
  };
}

function fixture(work?: (path: string, options: FetchOptions) => Promise<unknown>) {
  const calls: Array<{ path: string; body: unknown }> = [];
  const current = record();
  const api = new Api("https://music.invalid", null, async (path, options) => {
    calls.push({ path, body: options.body ? JSON.parse(options.body as string) : null });
    const value = work ? await work(path, options) : current;
    return { ok: true, status: 200, json: async () => value };
  });
  return { calls, api, model: new MusicMetadata(api, "release", "release") };
}

test("music edits send sparse overrides, explicit clears and current revisions", async () => {
  const { model, calls } = fixture();
  await model.load();
  assert.equal(model.ready(), false);
  model.set("edition", "");
  model.set("year", "1999");
  model.reset("label");
  assert.equal(model.getSnapshot().draft.label, "Source label");
  assert.equal(model.ready(), true);
  await model.save();
  assert.deepEqual(calls.at(-1)?.body, { revision: 4, overrides: { edition: null, year: 1999 } });
  assert.equal(model.ready(), false);
});

test("music validation handles UTF-8 limits on native engines without TextEncoder", async () => {
  const { model } = fixture();
  await model.load();
  for (const value of ["", " ", "bad\ntext", "é".repeat(151), "\ud800"]) {
    model.set("title", value);
    assert.equal(model.ready(), false);
  }
  model.set("title", "é".repeat(150));
  assert.equal(model.ready(), true);
  for (const value of ["0", "10000", "1.5", "1e3", "NaN", "02026"]) {
    model.set("year", value);
    assert.equal(model.ready(), false);
  }
  model.set("year", "2026");
  assert.equal(model.ready(), true);
});

test("failed saves preserve music drafts and revision conflicts require explicit reload", async () => {
  let failure: Error | null = new Error("Network disconnected");
  const { model } = fixture(async (_path, options) => {
    if (options.method === "PATCH" && failure) throw failure;
    return record();
  });
  await model.load();
  model.set("title", "Unfinished album");
  await assert.rejects(model.save(), /Network disconnected/);
  assert.equal(model.getSnapshot().draft.title, "Unfinished album");
  assert.equal(model.ready(), true);
  failure = new ApiError("music_metadata_changed", 409);
  await assert.rejects(model.save(), /music_metadata_changed/);
  assert.equal(model.getSnapshot().draft.title, "Unfinished album");
  assert.equal(model.getSnapshot().conflict, true);
  assert.equal(model.ready(), false);
  failure = null;
  await model.load();
  assert.equal(model.getSnapshot().draft.title, "Source album");
  assert.equal(model.getSnapshot().conflict, false);
});

test("closing a music editor discards a pending load or save response", async () => {
  let resolve!: (value: unknown) => void;
  let hold = true;
  const { model } = fixture(async () =>
    hold
      ? new Promise((yes) => {
          resolve = yes;
        })
      : record(),
  );
  const loading = model.load();
  model.clear();
  resolve(record());
  await loading;
  assert.equal(model.getSnapshot().record, null);
  hold = false;
  await model.load();
  model.set("title", "Late save");
  hold = true;
  const saving = model.save();
  model.clear();
  resolve(record());
  assert.equal(await saving, null);
  assert.equal(model.getSnapshot().record, null);
});

test("history pages stay bounded and restoration binds the current entity revision", async () => {
  const entry = {
    id: 8,
    revision: 4,
    previous: record(),
    next: record(),
    changedAt: "2026-10-20T00:00:00Z",
  };
  const { model, calls } = fixture(async (path) =>
    path.endsWith("/metadata-history?kind=release")
      ? { items: [entry], nextCursor: 8 }
      : path.includes("&cursor=")
        ? { items: [{ ...entry, id: 7 }], nextCursor: null }
        : record(),
  );
  await model.load();
  await model.history();
  await model.history(true);
  assert.deepEqual(
    model.getSnapshot().history.map(({ id }) => id),
    [7],
  );
  await model.restore(8);
  assert.equal(calls.length, 3);
  await model.restore(7);
  assert.match(calls.at(-1)!.path, /music-entities\/release\/restore-metadata\?kind=release$/);
  assert.deepEqual(calls.at(-1)?.body, { historyId: 7, revision: 4 });
});

test("undo cannot discard an unsaved music draft", async () => {
  const entry = {
    id: 8,
    revision: 4,
    previous: record(),
    next: record(),
    changedAt: "2026-10-20T00:00:00Z",
  };
  const { model, calls } = fixture(async (path) =>
    path.endsWith("/metadata-history?kind=release")
      ? { items: [entry], nextCursor: null }
      : record(),
  );
  await model.load();
  await model.history();
  model.set("title", "Unfinished album");
  assert.equal(await model.restore(8), null);
  assert.equal(model.getSnapshot().draft.title, "Unfinished album");
  assert.equal(calls.length, 2);
  model.set("year", "10000");
  assert.equal(model.fieldError("year"), "Enter a whole year from 1 to 9999.");
  model.set("title", "é".repeat(151));
  assert.equal(model.fieldError("title"), "Shorten this value.");
});
