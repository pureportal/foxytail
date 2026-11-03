import assert from "node:assert/strict";
import test from "node:test";
import { deploymentClient } from "./client.mjs";

test("deployed TLS proxy, secure cookies, scanning, scoped FLAC ranges, and cancellation", async () => {
  for (const name of [
    "COMPOSE_TEST_URL",
    "COMPOSE_TEST_CA",
    "COMPOSE_TEST_USERNAME",
    "COMPOSE_TEST_PASSWORD",
    "COMPOSE_TEST_MUSIC_ROOT",
  ]) {
    assert.ok(process.env[name], `${name} is required`);
  }
  const { origin, request, json, login } = await deploymentClient(
    process.env.COMPOSE_TEST_URL,
    process.env.COMPOSE_TEST_CA,
  );
  assert.equal((await request("/health/ready", { authenticated: false })).status, 200);
  const page = await request("/", { authenticated: false });
  assert.equal(page.status, 200);
  assert.ok(page.body.toString("utf8").includes("/assets/"));
  assert.ok(page.headers["content-security-policy"].includes("frame-ancestors 'none'"));
  const discovery = await json("/.well-known/media-platform");
  assert.match(discovery.server_id, /^[a-f0-9-]{36}$/);
  await login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
  assert.equal(
    (
      await request("/api/v1/requests", {
        method: "POST",
        headers: { Origin: "https://example.invalid" },
        data: { title: "Forbidden origin", kind: "movie" },
      })
    ).status,
    403,
  );
  const libraries = await json("/api/v1/libraries");
  const libraryName = "Compose verification music";
  const existing = libraries.find(
    (library) => library.name === libraryName && library.kinds.includes("music"),
  );
  const library =
    existing ??
    (await json("/api/v1/libraries", {
      method: "POST",
      data: {
        name: libraryName,
        managed: false,
        folders: [{ kind: "music", path: process.env.COMPOSE_TEST_MUSIC_ROOT }],
      },
    }));
  const scan = await json(`/api/v1/libraries/${library.id}/scan`, { method: "POST" });
  let scanned = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    const jobs = await json("/api/v1/jobs");
    const job = jobs.find((job) => job.id === scan.job_id);
    assert.notEqual(job?.state, "failed", "The container scan failed");
    if (job?.state === "done") {
      scanned = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  assert.ok(scanned, "The container worker did not finish the scan");
  let item;
  for (let attempt = 0; attempt < 60; attempt++) {
    const result = await json(`/api/v1/items?library_id=${library.id}`);
    item = result.items.find((item) => item.title === "Container Track");
    if (item) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  assert.ok(item, "The container worker did not scan the real FLAC fixture");
  const session = await json("/api/v1/playback/sessions", {
    method: "POST",
    data: {
      item_id: item.id,
      capabilities: {
        containers: ["flac"],
        video_codecs: [],
        audio_codecs: ["flac"],
        hdr: false,
        max_bitrate: 0,
        max_width: 1920,
        max_height: 1080,
      },
    },
  });
  try {
    assert.equal(new URL(session.media_url).origin, origin.origin);
    const range = await request(session.media_url, {
      authenticated: false,
      headers: { Range: "bytes=0-3" },
    });
    assert.equal(range.status, 206);
    assert.equal(range.headers["content-length"], "4");
    assert.equal(range.body.toString("ascii"), "fLaC");
    assert.match(range.headers["cache-control"], /no-store/);
    const head = await request(session.media_url, {
      method: "HEAD",
      authenticated: false,
      headers: { Range: "bytes=0-3" },
    });
    assert.equal(head.status, 206);
    assert.equal(head.headers["content-length"], "4");
    assert.equal(head.body.length, 0);
    const invalid = new URL(session.media_url);
    invalid.searchParams.set("ticket", "invalid");
    assert.equal((await request(invalid, { authenticated: false })).status, 404);
  } finally {
    assert.equal(
      (await request(`/api/v1/playback/sessions/${session.session_id}`, { method: "DELETE" }))
        .status,
      204,
    );
  }
  assert.equal((await request(session.media_url, { authenticated: false })).status, 404);
  assert.equal((await json("/.well-known/media-platform")).server_id, discovery.server_id);
});
