import assert from "node:assert/strict";
import test from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { Artwork } from "../packages/features/src/artwork.ts";
import type { ArtworkKind, ArtworkRef } from "@foxytail/contracts";

const fingerprint = "a".repeat(64);
const backdrop = "b".repeat(64);
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
const reference = (id: string, kind: ArtworkKind = "item"): ArtworkRef => ({
  kind,
  id,
  fingerprint,
  backdrop_fingerprint: backdrop,
});

function serve(respond: (url: string, init: RequestInit) => Promise<Response> | Response) {
  const requests: { url: string; init: RequestInit }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return respond(url, init);
  }) as typeof fetch;
  return { requests, restore: () => (globalThis.fetch = original) };
}

test("artwork loads the fingerprinted JPEG with the session token", async (context) => {
  const server = serve(() => new Response(jpeg()));
  context.after(server.restore);
  const artwork = new Artwork(new Api("https://media.example", "private-token"));
  await artwork.load(reference("token"));
  assert.equal(
    server.requests[0]!.url,
    `https://media.example/api/v1/artwork/item/token?fingerprint=${fingerprint}`,
  );
  assert.equal(
    (server.requests[0]!.init.headers as Record<string, string>).Authorization,
    "Bearer private-token",
  );
  const { image, status } = artwork.getSnapshot();
  assert.equal(status, "ready");
  assert.equal(image?.fingerprint, fingerprint);
  assert.match(image!.url, /^blob:/);
});

test("artwork is fetched once and shared between views of the same title", async (context) => {
  const server = serve(() => new Response(jpeg()));
  context.after(server.restore);
  const api = new Api("https://media.example", "token");
  const first = new Artwork(api);
  const second = new Artwork(api);
  await Promise.all([first.load(reference("shared")), second.load(reference("shared"))]);
  const third = new Artwork(api);
  await third.load(reference("shared"));
  assert.equal(server.requests.length, 1);
  assert.equal(third.getSnapshot().image?.url, first.getSnapshot().image?.url);
});

test("anything other than a bounded JPEG is unavailable", async (context) => {
  let body: Blob = jpeg();
  const server = serve(() => new Response(body));
  context.after(server.restore);
  const artwork = new Artwork(new Api("https://media.example", "token"));
  for (const [index, invalid] of [
    new Blob(["<svg/>"], { type: "image/svg+xml" }),
    new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/jpeg" }),
    new Blob([new Uint8Array(2 * 1024 * 1024 + 1).fill(0xff)], { type: "image/jpeg" }),
  ].entries()) {
    body = invalid;
    await artwork.load(reference(`invalid-${index}`));
    assert.deepEqual(artwork.getSnapshot(), { image: null, status: "unavailable" });
  }
  await artwork.load({ kind: "item", id: "invalid", fingerprint: "nope" });
  assert.equal(artwork.getSnapshot().status, "unavailable");
});

test("late responses after clear or a newer load cannot restore an old image", async (context) => {
  const pending: ((response: Response) => void)[] = [];
  const server = serve(() => new Promise<Response>((resolve) => pending.push(resolve)));
  context.after(server.restore);
  const artwork = new Artwork(new Api("https://media.example", "token"));
  const cleared = artwork.load(reference("cleared"));
  artwork.clear();
  pending[0]!(new Response(jpeg()));
  await cleared;
  assert.deepEqual(artwork.getSnapshot(), { image: null, status: "idle" });
  const old = artwork.load(reference("old"));
  const current = artwork.load(reference("current"));
  pending[2]!(new Response(JSON.stringify({ error: "artwork_unavailable" }), { status: 404 }));
  await current;
  pending[1]!(new Response(jpeg()));
  await old;
  assert.deepEqual(artwork.getSnapshot(), { image: null, status: "unavailable" });
});

test("backdrops request their own variant and fingerprint", async (context) => {
  const server = serve(() => new Response(jpeg()));
  context.after(server.restore);
  const artwork = new Artwork(new Api("https://media.example", "token"));
  await artwork.load(reference("hero", "movie"), "backdrop");
  assert.equal(
    server.requests[0]!.url,
    `https://media.example/api/v1/artwork/movie/hero?variant=backdrop&fingerprint=${backdrop}`,
  );
  assert.equal(artwork.getSnapshot().image?.fingerprint, backdrop);
  await artwork.load({ kind: "movie", id: "hero", fingerprint }, "backdrop");
  assert.equal(artwork.getSnapshot().status, "unavailable");
});
