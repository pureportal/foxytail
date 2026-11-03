import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { withCacheContainers } from "./cache-fixture.mjs";

await withCacheContainers(async ({ image, schema, output, api, request, until, route }) => {
  const library = await api("/api/v1/libraries", "POST", {
    name: "Container smart music",
    folders: [{ kind: "music", path: "/data/music" }],
  });
  const tracks = async () => (await api(`/api/v1/items?library_id=${library.id}`)).items;
  await until(async () => (await tracks()).length === 1);
  const track = (await tracks())[0];
  const created = await api("/api/v1/music/playlists", "POST", {
    name: "Container smart playlist",
    definition: {
      kind: "smart",
      rules: {
        mode: "all",
        conditions: [
          { field: "library", id: library.id },
          { field: "title", contains: "Track" },
        ],
      },
    },
  });
  const url = `/api/v1/music/playlists/${created.id}`;
  const playlist = await api(url);
  assert.equal(playlist.kind, "smart");
  assert.equal(playlist.revision, 1);
  assert.deepEqual(
    playlist.items.map((item) => item.id),
    [track.id],
  );
  assert.equal(playlist.has_more, false);
  const updated = {
    revision: playlist.revision,
    name: "Container live favorites",
    definition: { kind: "smart", rules: { mode: "all", conditions: [{ field: "favorite" }] } },
  };
  assert.equal((await request(url, "PUT", updated)).status, 204);
  assert.equal((await request(url, "PUT", updated)).status, 409);
  assert.equal((await api(url)).items.length, 0);
  assert.equal((await request(`/api/v1/items/${track.id}/favorite`, "PUT")).status, 204);
  const favorite = await api(url);
  assert.equal(favorite.revision, 2);
  assert.deepEqual(
    favorite.items.map((item) => item.id),
    [track.id],
  );
  const session = await api("/api/v1/playback/sessions", "POST", {
    item_id: favorite.items[0].id,
    music_only: true,
    capabilities: { containers: ["mp4"], audio_codecs: ["aac"], video_codecs: [] },
  });
  assert.equal(session.plan.mode, "audio-transcode");
  await until(async () => (await request(route(session.media_url), "HEAD")).status === 200);
  const media = await request(route(session.media_url).replace("index.m3u8", "init.mp4"));
  assert.equal(media.status, 200);
  assert(media.body.length > 32);
  assert.equal(
    (await request(`/api/v1/playback/sessions/${session.session_id}`, "DELETE")).status,
    204,
  );
  assert.equal((await request(`${url}?revision=1`, "DELETE")).status, 409);
  assert.equal((await request(`${url}?revision=2`, "DELETE")).status, 204);
  assert.equal((await request(url)).status, 404);
  const ids = [];
  for (let offset = 0; offset < 55; offset += 10) {
    const created = await Promise.all(
      Array.from({ length: Math.min(10, 55 - offset) }, (_, index) =>
        api("/api/v1/music/playlists", "POST", {
          name: `Container browse ${String(offset + index).padStart(3, "0")}`,
          definition: { kind: "manual", items: [] },
        }),
      ),
    );
    ids.push(...created.map((value) => value.id));
  }
  const listRoute = "/api/v1/music/playlists?query=Container%20browse&limit=10";
  const first = await api(listRoute);
  assert.deepEqual(
    first.items.map((value) => value.id),
    ids.slice(0, 10),
  );
  assert(first.next_cursor);
  assert.equal(
    (
      await request(
        `/api/v1/music/playlists?query=changed&cursor=${encodeURIComponent(first.next_cursor)}`,
      )
    ).status,
    400,
  );
  assert.equal(
    (await request(`/api/v1/music/playlists/${ids[9]}?revision=1`, "DELETE")).status,
    204,
  );
  const afterDelete = await api(`${listRoute}&cursor=${encodeURIComponent(first.next_cursor)}`);
  assert.deepEqual(
    afterDelete.items.map((value) => value.id),
    ids.slice(10, 20),
  );
  const listed = [];
  let cursor;
  do {
    const page = await api(listRoute + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""));
    assert(page.items.length <= 10);
    listed.push(...page.items.map((value) => value.id));
    cursor = page.next_cursor;
  } while (cursor);
  assert.deepEqual(
    listed,
    ids.filter((_, index) => index !== 9),
  );
  const literal = await api("/api/v1/music/playlists", "POST", {
    name: "Container literal %_\\ α",
    definition: { kind: "manual", items: [] },
  });
  const literalPage = await api("/api/v1/music/playlists?query=" + encodeURIComponent("%_\\"));
  assert.deepEqual(
    literalPage.items.map((value) => value.id),
    [literal.id],
  );
  assert.equal(literalPage.next_cursor, null);
  await writeFile(
    path.join(output, "container-smart-playlists.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        image,
        schema,
        actualScannedMusic: true,
        libraryAndTitleRulesPersist: true,
        favoriteMembershipUpdatesWithoutRuleChanges: true,
        staleUpdatesAndDeletionRejected: true,
        evaluatedTrackTranscodesAndServesAudio: true,
        currentRevisionDeletionVerified: true,
        boundedPlaylistPages: true,
        literalPlaylistSearch: true,
        changedPlaylistQueryRejectsCursor: true,
        deletedAnchorContinuation: true,
      },
      null,
      2,
    ) + "\n",
  );
});
