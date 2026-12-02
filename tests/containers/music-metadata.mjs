import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { containerSectionFolder } from "../support/library-sections.ts";
import { withCacheContainers } from "./cache-fixture.mjs";

await withCacheContainers(
  async ({ image, schema, output, db, api, request, until, docker, workerName }) => {
    const library = await api("/api/v1/libraries", "POST", {
      name: "Editable music",
      roots: [{ folder: "/data/music" }],
    });
    const source = `${containerSectionFolder("/data/music", "music")}/Track.flac`;
    const original = (await docker("exec", workerName, "sha256sum", source)).split(" ")[0];
    let scanned;
    await until(async () => {
      scanned = (await api(`/api/v1/items?section=music&library_id=${library.id}`)).items;
      return scanned.length > 0;
    });
    assert.equal((await api(`/api/v1/music/releases?library_id=${library.id}`)).items.length, 0);
    for (const item of scanned) {
      assert.equal(
        (
          await request(`/api/v1/items/${item.id}`, "PATCH", {
            title: item.title,
            metadata: {
              ...item.metadata,
              artist: "Source artist",
              album_artist: "Source artist",
              album: "Source album",
            },
            locked_fields: [],
          })
        ).status,
        204,
      );
    }
    const release = (await api(`/api/v1/music/releases?library_id=${library.id}`)).items[0];
    assert(release);
    const artist = (await api(`/api/v1/music/artists?library_id=${library.id}`)).items[0];
    assert(artist);
    const artistRoute = `/api/v1/music/metadata/artist/${artist.id}`;
    const releaseRoute = `/api/v1/music/metadata/release/${release.id}`;
    const initialArtist = await api(artistRoute);
    const initial = await api(releaseRoute);
    const artistEdit = await api(artistRoute, "PUT", {
      revision: initialArtist.revision,
      overrides: { name: "Container canonical artist" },
    });
    let current = await api(releaseRoute, "PUT", {
      revision: initial.revision,
      overrides: { title: "Container album", label: "Edited label", edition: null, year: 1999 },
    });
    assert.equal(current.fields.title, "Container album");
    assert.equal(current.fields.edition, null);
    const firstEdit = (await api(`${releaseRoute}/history`)).items[0].id;
    assert.equal(
      (
        await request(releaseRoute, "PUT", {
          revision: initial.revision,
          overrides: { title: "Stale edit" },
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await request(releaseRoute, "PUT", {
          revision: current.revision,
          overrides: { title: null },
        })
      ).status,
      400,
    );
    const scan = await api(`/api/v1/libraries/${library.id}/scan`, "POST");
    await until(
      async () =>
        (await api("/api/v1/jobs")).find((job) => job.id === scan.job_id)?.state === "done",
    );
    assert.deepEqual(await api(releaseRoute), current);
    assert.deepEqual(await api(artistRoute), artistEdit);
    const tracks = (await api(`/api/v1/music/releases/${release.id}/tracks`)).items;
    for (const { item } of tracks) {
      const edited = await request(`/api/v1/items/${item.id}`, "PATCH", {
        title: item.title,
        metadata: { ...item.metadata, label: "Current container source" },
        locked_fields: [],
      });
      assert.equal(edited.status, 204);
    }
    current = await api(releaseRoute);
    assert.equal(current.fields.label, "Edited label");
    assert.equal(current.source_fields.label, "Current container source");
    const { label: omitted, ...overrides } = current.overrides;
    assert.equal(omitted, "Edited label");
    current = await api(releaseRoute, "PUT", { revision: current.revision, overrides });
    assert.equal(current.fields.label, "Current container source");
    current = await api(`${releaseRoute}/history/${firstEdit}/restore`, "POST", {
      revision: current.revision,
    });
    assert.deepEqual(current.overrides, {});
    assert.equal(current.fields.title, initial.fields.title);
    assert.equal(current.fields.label, "Current container source");
    const challengeResponse = await request(
      "/api/v1/auth/device/start",
      "POST",
      { device_name: "Music viewer" },
      {},
      false,
    );
    assert.equal(challengeResponse.status, 200);
    const challenge = JSON.parse(challengeResponse.body);
    assert.equal(
      (
        await request("/api/v1/auth/device/approve", "POST", {
          user_code: challenge.user_code,
          administration: false,
        })
      ).status,
      200,
    );
    const grantResponse = await request(
      "/api/v1/auth/device/poll",
      "POST",
      { device_code: challenge.device_code },
      {},
      false,
    );
    assert.equal(grantResponse.status, 200);
    const grant = JSON.parse(grantResponse.body);
    const viewer = { Authorization: `Bearer ${grant.access_token}` };
    assert.equal((await request(releaseRoute, "GET", undefined, viewer, false)).status, 403);
    assert.equal(
      (
        await request(
          releaseRoute,
          "PUT",
          { revision: current.revision, overrides: {} },
          viewer,
          false,
        )
      ).status,
      403,
    );
    await db.query(`UPDATE "${schema}".libraries SET protected=true WHERE id=$1`, [library.id]);
    assert.equal((await request(releaseRoute)).status, 404);
    assert.equal((await request(`${releaseRoute}/history`)).status, 404);
    assert.equal((await request(artistRoute)).status, 404);
    assert.equal((await docker("exec", workerName, "sha256sum", source)).split(" ")[0], original);
    await writeFile(
      path.join(output, "container-music-metadata.json"),
      JSON.stringify(
        {
          recordedAt: new Date().toISOString(),
          image,
          schema,
          artistId: artist.id,
          releaseId: release.id,
          originalSha256: original,
          actualWorkerScan: true,
          overridesSurviveScan: true,
          staleEditRejected: true,
          currentSourceRestored: true,
          viewerRejected: true,
          protectedLibraryHidden: true,
          originalPreserved: true,
          hardwareOrReferencePerformanceQualified: false,
        },
        null,
        2,
      ) + "\n",
    );
    console.log(
      "Production music artist/edition editing, history, permissions and original preservation passed.",
    );
  },
);
