import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { containerSectionFolder } from "../support/library-sections.ts";
import { withCacheContainers } from "./cache-fixture.mjs";

const movieFolder = containerSectionFolder("/data/movies", "movie");

await withCacheContainers(
  async ({ api, request, route, until, db, schema, docker, workerName, image, output }) => {
    const title = "Catalog Linux movie";
    const created = await api("/api/v1/requests", "POST", { kind: "movie", title });
    const source = {
      provider: "tmdb",
      reference: { entity: "movie", id: "86420", locale: "en-US" },
      fields: { title },
      external_ids: { "tmdb:movie": { entity: "movie", id: "86420" } },
      fetched_at: new Date().toISOString(),
      attribution: "Catalog test",
    };
    await db.query(`UPDATE "${schema}".requests SET source_metadata=$2 WHERE id=$1`, [
      created.id,
      source,
    ]);
    const nfo = async (id) =>
      docker(
        "exec",
        workerName,
        "sh",
        "-c",
        `printf "%s" "$1" > ${movieFolder}/Film.nfo`,
        "catalog-nfo",
        `<movie><title>${title}</title><uniqueid type="tmdb">${id}</uniqueid></movie>`,
      );
    await nfo("86420");
    const library = await api("/api/v1/libraries", "POST", {
      name: "Existing Linux films",
      roots: [{ folder: "/data/movies" }],
    });
    const detail = () => api(`/api/v1/requests/${created.id}`);
    await until(async () => (await detail()).request.status === "available");
    assert.equal((await detail()).items.length, 1);
    await docker(
      "exec",
      workerName,
      "mv",
      "--",
      `${movieFolder}/Film.mkv`,
      `${movieFolder}/Film.hidden`,
    );
    await api(`/api/v1/libraries/${library.id}/scan`, "POST");
    await until(async () => (await detail()).request.reason === "catalog_media_unavailable");
    assert.equal((await detail()).items.length, 0);
    await docker(
      "exec",
      workerName,
      "mv",
      "--",
      `${movieFolder}/Film.hidden`,
      `${movieFolder}/Film.mkv`,
    );
    await api(`/api/v1/libraries/${library.id}/scan`, "POST");
    await until(async () => (await detail()).request.status === "available");
    await nfo("86421");
    await api(`/api/v1/libraries/${library.id}/scan`, "POST");
    await until(async () => (await detail()).request.reason === "catalog_media_unavailable");
    await nfo("86420");
    await api(`/api/v1/libraries/${library.id}/scan`, "POST");
    await until(async () => (await detail()).request.status === "available");
    const playback = await api("/api/v1/playback-sessions", "POST", {
      item_id: (await detail()).items[0].id,
      capabilities: { containers: ["mkv"], video_codecs: ["h264"], audio_codecs: ["aac"] },
    });
    assert.equal(playback.plan.mode, "direct");
    const bytes = await request(route(playback.media_url));
    assert.equal(bytes.status, 200);
    const original = (
      await docker("exec", workerName, "sha256sum", `${movieFolder}/Film.mkv`)
    ).split(/\s+/)[0];
    assert.equal(createHash("sha256").update(bytes.body).digest("hex"), original);
    assert.equal(
      (await db.query(`SELECT count(*) FROM "${schema}".acquisitions`)).rows[0].count,
      "0",
    );
    assert.equal(
      (await db.query(`SELECT count(*) FROM "${schema}".integrations`)).rows[0].count,
      "0",
    );
    await writeFile(
      path.join(output, "container-request-catalog.json"),
      JSON.stringify(
        {
          recordedAt: new Date().toISOString(),
          image,
          trustedTls: true,
          separateApiAndWorker: true,
          nonRootReadOnlyRuntime: true,
          existingReadOnlyLibrary: true,
          canonicalCatalogFulfillment: true,
          missingMediaRecovery: true,
          changedIdentityRecovery: true,
          originalDirectPlayback: true,
          acquisitions: 0,
          integrations: 0,
        },
        null,
        2,
      ) + "\n",
    );
    console.log(
      "Production Linux catalog matching, missing-file and identity recovery, and original playback passed without a downloader.",
    );
  },
  { writableMedia: true },
);
