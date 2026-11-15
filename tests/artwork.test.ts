import assert from "node:assert/strict";
import test from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { Artwork } from "../packages/features/src/artwork.ts";
import type { ArtworkKind, ArtworkRef } from "@foxytail/contracts";

const fingerprint = "a".repeat(64);
const reference = (id = "item") => ({ kind: "item" as const, id, fingerprint });
const image = { fingerprint, width: 512, height: 768, data_url: "data:image/jpeg;base64,/9j/2Q==" };
const response = (value: unknown) => ({ ok: true, status: 200, json: async () => value });

test("artwork stays in its authenticated server session and rejects late responses after clear", async () => {
  let resolve!: (value: ReturnType<typeof response>) => void;
  const api = new Api("https://media.example", "private-token", async (path, options) => {
    assert.equal(path, "https://media.example/api/v1/artwork/item/item");
    assert.equal(options.headers?.Authorization, "Bearer private-token");
    assert.equal(options.cache, "no-store");
    return new Promise((yes) => {
      resolve = yes;
    });
  });
  const artwork = new Artwork(api);
  const loading = artwork.load(reference("item"));
  artwork.clear();
  resolve(response(image));
  await loading;
  assert.deepEqual(artwork.getSnapshot(), { image: null, status: "idle" });
});

test("artwork accepts bounded JPEG data and removes obsolete images on replacement or rejection", async () => {
  let value: unknown = image;
  const artwork = new Artwork(
    new Api("https://media.example", "token", async () => response(value)),
  );
  await artwork.load(reference("item"));
  assert.deepEqual(artwork.getSnapshot().image, image);
  for (value of [
    null,
    { ...image, fingerprint: "b".repeat(64) },
    { ...image, width: 513 },
    { ...image, height: -1 },
    { ...image, data_url: "https://other.example/image" },
    { ...image, data_url: "data:image/svg+xml;base64,PHN2Zz4=" },
    { ...image, data_url: "data:image/jpeg;base64," + "A".repeat(2796205) },
  ]) {
    await artwork.load(reference("item"));
    assert.deepEqual(artwork.getSnapshot(), { image: null, status: "unavailable" });
  }
});

test("out-of-order artwork and unavailable cache responses cannot restore an old image", async () => {
  const pending: ((value: ReturnType<typeof response>) => void)[] = [];
  const artwork = new Artwork(
    new Api(
      "https://media.example",
      "token",
      async () => new Promise((resolve) => pending.push(resolve)),
    ),
  );
  const old = artwork.load(reference("old"));
  const current = artwork.load(reference("current"));
  pending[1](response(null));
  await current;
  pending[0](response(image));
  await old;
  assert.deepEqual(artwork.getSnapshot(), { image: null, status: "unavailable" });
  const failed = new Artwork(
    new Api("https://media.example", "token", async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: "artwork_unavailable" }),
    })),
  );
  await failed.load(reference("item"));
  assert.equal(failed.getSnapshot().status, "unavailable");
});

test("entity artwork uses its explicit resource and an immutable request descriptor", async () => {
  for (const kind of ["item", "movie", "series", "release", "artist"] as ArtworkKind[]) {
    let resolve!: (value: ReturnType<typeof response>) => void;
    const model = new Artwork(
      new Api("https://media.example", "token", async (path) => {
        assert.equal(path, `https://media.example/api/v1/artwork/${kind}/resource`);
        return new Promise((yes) => {
          resolve = yes;
        });
      }),
    );
    const descriptor: ArtworkRef = { kind, id: "resource", fingerprint };
    const loading = model.load(descriptor);
    descriptor.id = "changed";
    descriptor.fingerprint = "b".repeat(64);
    resolve(response(image));
    await loading;
    assert.equal(model.getSnapshot().image?.fingerprint, fingerprint);
  }
});

test("backdrops use their own authenticated variant and reject mismatched posters", async () => {
  const backdrop = "b".repeat(64);
  let calls = 0;
  let result = { ...image, fingerprint: backdrop, width: 1920, height: 1080 };
  const model = new Artwork(
    new Api("https://media.example", "token", async (path, options) => {
      calls++;
      assert.equal(path, "https://media.example/api/v1/artwork/movie/resource?variant=backdrop");
      assert.equal(options.headers?.Authorization, "Bearer token");
      return response(result);
    }),
  );
  await model.load(
    { kind: "movie", id: "resource", fingerprint, backdrop_fingerprint: backdrop },
    "backdrop",
  );
  assert.equal(model.getSnapshot().image?.fingerprint, backdrop);
  for (const oversized of [{ width: 1921 }, { height: 1081 }]) {
    result = { ...result, ...oversized };
    await model.load(
      { kind: "movie", id: "resource", fingerprint, backdrop_fingerprint: backdrop },
      "backdrop",
    );
    assert.equal(model.getSnapshot().image, null);
    result = { ...result, width: 1920, height: 1080 };
  }
  result = { ...result, fingerprint };
  await model.load(
    { kind: "movie", id: "resource", fingerprint, backdrop_fingerprint: backdrop },
    "backdrop",
  );
  assert.equal(model.getSnapshot().status, "unavailable");
  await model.load({ kind: "movie", id: "resource", fingerprint }, "backdrop");
  assert.equal(calls, 4);
  assert.equal(model.getSnapshot().status, "unavailable");
});
