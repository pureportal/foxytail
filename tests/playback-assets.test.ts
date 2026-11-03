import assert from "node:assert/strict";
import test from "node:test";
import { waitForPlaybackAsset } from "../apps/web/src/playbackAssets.ts";

test("media preparation retries readiness responses without following redirects", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  let requested!: () => void;
  const pending = new Promise<void>((resolve) => {
    requested = resolve;
  });
  context.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    assert.equal(options.method, "HEAD");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    requested();
    return new Response(null, { status: ++attempts === 1 ? 503 : 200 });
  });
  const prepared = waitForPlaybackAsset(
    "https://media.example/subtitles.vtt?ticket=secret",
    new AbortController().signal,
  );
  await pending;
  await Promise.resolve();
  context.mock.timers.tick(500);
  await prepared;
  assert.equal(attempts, 2);
});

test("cancelled preparation never retries a retired media ticket", async (context) => {
  let attempts = 0;
  const controller = new AbortController();
  let requested!: () => void;
  const pending = new Promise<void>((resolve) => {
    requested = resolve;
  });
  context.mock.method(globalThis, "fetch", async () => {
    attempts++;
    requested();
    return new Response(null, { status: 503 });
  });
  const prepared = waitForPlaybackAsset("https://media.example/manifest", controller.signal);
  await pending;
  await Promise.resolve();
  controller.abort();
  await assert.rejects(prepared, { name: "AbortError" });
  assert.equal(attempts, 1);
});

test("media authorization errors stop preparation and keep tickets out of errors", async (context) => {
  let attempts = 0;
  context.mock.method(globalThis, "fetch", async () => {
    attempts++;
    return new Response(null, { status: 404 });
  });
  await assert.rejects(
    waitForPlaybackAsset(
      "https://media.example/subtitles.vtt?ticket=secret",
      new AbortController().signal,
    ),
    (error: Error) =>
      error.message.includes("Close the player") && !error.message.includes("secret"),
  );
  assert.equal(attempts, 1);
});
