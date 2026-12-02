import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { containerSectionFolder } from "../support/library-sections.ts";
import { libraryDirectories, withCacheContainers } from "./cache-fixture.mjs";

const animeFolder = containerSectionFolder("/data/anime", "anime");
const movieFile = `${containerSectionFolder("/data/movies", "movie")}/Film.mkv`;

await withCacheContainers(
  async ({ run, image, schema, output, db, docker, api, request, until }) => {
    await docker(
      "run",
      "--rm",
      "--user",
      "1000:1000",
      "--read-only",
      "--network",
      "none",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges:true",
      "--mount",
      `type=volume,src=foxytail-cache-media-${run},dst=/data`,
      "--entrypoint",
      "sh",
      image,
      "-ec",
      `
mkdir -p ${libraryDirectories("/data/anime").join(" ")} '${animeFolder}/Cowboy Bebop/Season 01'
cp ${movieFile} '${animeFolder}/Cowboy Bebop/Season 01/Cowboy Bebop S01E01.mkv'
printf '%s' '<tvshow><title>Cowboy Bebop</title><uniqueid type="anilist" entity="anime">1</uniqueid></tvshow>' > '${animeFolder}/Cowboy Bebop/tvshow.nfo'
printf '%s' '<episodedetails><title>Asteroid Blues</title><season>1</season><episode>1</episode></episodedetails>' > '${animeFolder}/Cowboy Bebop/Season 01/Cowboy Bebop S01E01.nfo'
ffmpeg -hide_banner -loglevel error -f lavfi -i color=c=teal:s=768x1152 -frames:v 1 -threads 2 '${animeFolder}/Cowboy Bebop/poster.png'
`,
    );
    const library = (
      await api("/api/v1/libraries", "POST", {
        name: "Artwork sources",
        roots: [{ folder: "/data/anime" }],
      })
    ).id;
    let series;
    await until(async () => {
      series = (await api(`/api/v1/television/series?library_id=${library}`)).items[0];
      return Boolean(series?.artwork);
    });
    const asset = `/api/v1/artwork/series/${series.id}`;
    const selection = `${asset}/selection`;
    const original = series.artwork.fingerprint;
    const current = async () => (await api(selection)).artwork?.fingerprint ?? null;
    await api(selection, "PUT", { mode: "none" });
    assert.equal(await current(), null);
    await api(`/api/v1/libraries/${library}/scan`, "POST");
    await until(
      async () =>
        !(await api("/api/v1/jobs")).some(
          (job) => job.kind === "scan" && ["queued", "running"].includes(job.state),
        ),
    );
    assert.equal(await current(), null);
    await api(selection, "PUT", { mode: "local" });
    await until(async () => (await current()) === original);
    const integration = (
      await api("/api/v1/integrations", "POST", {
        kind: "anilist",
        name: "AniList qualification",
        base_url: "https://graphql.anilist.co",
        secret: "",
      })
    ).id;
    const choices = await api(selection);
    assert(
      choices.providers.some(
        (provider) =>
          provider.integration_id === integration &&
          provider.references.some(
            (reference) => reference.id === "1" && reference.entity === "media",
          ),
      ),
    );
    const queued = await api(selection, "PUT", {
      mode: "provider",
      integration_id: integration,
      reference: { entity: "media", id: "1", locale: "en" },
    });
    assert.equal(await current(), original);
    await until(async () => {
      const operation = await api(`/api/v1/provider-operations/${queued.operation_id}`);
      assert(!["failed", "cancelled"].includes(operation.state), JSON.stringify(operation));
      return operation.state === "ready";
    });
    const selected = await current();
    assert.notEqual(selected, original);
    assert.equal(
      (
        await db.query(
          `SELECT credit->>'provider' AS provider FROM "${schema}".artwork_links WHERE target_kind='series' AND target_id=$1`,
          [series.id],
        )
      ).rows[0].provider,
      "anilist",
    );
    const selectedArtwork = `${asset}?fingerprint=${selected}`;
    const response = await request(selectedArtwork);
    assert.equal(response.status, 200);
    assert.equal(response.headers["cache-control"], "private, no-store");
    assert.equal(response.headers["content-type"], "image/jpeg");
    assert.deepEqual(response.body.subarray(0, 2), Buffer.from([255, 216]));
    assert.equal((await request(selectedArtwork, "GET", undefined, { Cookie: "" })).status, 401);
    await api(`/api/v1/libraries/${library}/scan`, "POST");
    await until(
      async () =>
        !(await api("/api/v1/jobs")).some(
          (job) => job.kind === "scan" && ["queued", "running"].includes(job.state),
        ),
    );
    assert.equal(await current(), selected);
    await db.query(`UPDATE "${schema}".libraries SET protected=true WHERE id=$1`, [library]);
    assert.equal((await request(selectedArtwork)).status, 404);
    assert.equal(
      (
        await db.query(
          `SELECT count(*)::int AS count FROM "${schema}".artwork_links WHERE library_id=$1 AND credit IS NOT NULL`,
          [library],
        )
      ).rows[0].count,
      0,
    );
    assert.equal(
      (
        await db.query(
          `SELECT mode FROM "${schema}".artwork_selections WHERE target_kind='series' AND target_id=$1`,
          [series.id],
        )
      ).rows[0].mode,
      "local",
    );
    const accounting = (
      await db.query(
        `SELECT used_bytes=(SELECT coalesce(sum(bytes),0)::bigint FROM "${schema}".artwork_blobs) AS matches FROM "${schema}".artwork_storage WHERE id`,
      )
    ).rows[0];
    assert(accounting.matches);
    await writeFile(
      path.join(output, `container-provider-artwork-${run}.json`),
      JSON.stringify(
        {
          recordedAt: new Date().toISOString(),
          image,
          schema,
          trustedTls: true,
          publicAniListApiAndCdn: true,
          localAndNoneSurviveScanning: true,
          matchedReferenceOffered: true,
          queuedReplacementPreservesPreviousImage: true,
          providerSelectionSurvivesScanning: true,
          creditedNormalizedJpeg: true,
          privateNoStore: true,
          anonymousDenied: true,
          protectionRemovesProviderReferences: true,
          accountingMatches: true,
        },
        null,
        2,
      ) + "\n",
    );
  },
);
console.log("Container provider artwork verification passed.");
