import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { containerSectionFolder } from "../support/library-sections.ts";
import { libraryDirectories, withCacheContainers } from "./cache-fixture.mjs";

const movieFile = `${containerSectionFolder("/data/movies", "movie")}/Film.mkv`;
const seriesFolder = containerSectionFolder("/data/series", "series");
const animeFolder = containerSectionFolder("/data/anime", "anime");
const nfoFolder = containerSectionFolder("/data/nfo-series", "series");

await withCacheContainers(
  async ({ run, image, schema, output, db, docker, api, request, route, until, workerName }) => {
    assert.match(run, /^[a-f0-9]{16}$/);
    assert.match(schema, /^[a-z][a-z0-9_]{1,62}$/);
    const original = (await docker("exec", workerName, "sha256sum", movieFile))
      .trim()
      .split(/\s+/)[0];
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
      "--memory",
      "128m",
      "--cpus",
      "1",
      "--mount",
      `type=volume,src=foxytail-cache-media-${run},dst=/data`,
      "--entrypoint",
      "sh",
      image,
      "-ec",
      `
mkdir -p ${libraryDirectories("/data/series", "/data/anime", "/data/nfo-series").join(" ")}
cp ${movieFile} ${seriesFolder}/Show.S01E02-E04.mkv
cp ${movieFile} ${seriesFolder}/Show.S01E05.mkv
cp ${movieFile} ${seriesFolder}/Show.S02E06.mkv
cp ${movieFile} ${seriesFolder}/Show.1920x1080.mkv
cp ${movieFile} '${animeFolder}/Show - 012-013 [1080p].mkv'
printf '%s' '<tvshow><title>Filename series</title></tvshow>' > ${seriesFolder}/tvshow.nfo
printf '%s' '<tvshow><title>Filename anime</title></tvshow>' > ${animeFolder}/tvshow.nfo
printf '%s' '<episodedetails><title>Explicit special</title><season>0</season><episode>7</episode></episodedetails>' > ${seriesFolder}/Show.S01E05.nfo
printf '%s' '<episodedetails><title>Incomplete numbering</title><season>3</season></episodedetails>' > ${seriesFolder}/Show.S02E06.nfo
cp ${movieFile} ${nfoFolder}/Combined.mkv
printf '%s' '<tvshow><title>NFO series</title></tvshow>' > ${nfoFolder}/tvshow.nfo
printf '%s' '<episodedetails><title>Last orbit</title><absolute_episode>12</absolute_episode><aired>2026-10-01</aired><uniqueid type="tmdb">101</uniqueid></episodedetails>' > ${nfoFolder}/Combined-S01E12.nfo
printf '%s' '<episodedetails><title>First sunrise</title><absolute_episode>13</absolute_episode><originaltitle>Morning alias</originaltitle><uniqueid type="tmdb">102</uniqueid></episodedetails>' > ${nfoFolder}/Combined-S02E01.nfo
`,
    );
    const outcomes = [];
    for (const kind of ["series", "anime"]) {
      const library = await api("/api/v1/libraries", "POST", {
        name: kind,
        roots: [{ folder: `/data/${kind}` }],
      });
      await until(async () => {
        const libraries = await api("/api/v1/libraries");
        return libraries.find((value) => value.id === library.id)?.scanned_at != null;
      });
      const series = (await api(`/api/v1/television/series?library_id=${library.id}`)).items[0];
      assert.equal(series.available_count, kind === "anime" ? 2 : 4);
      const episodes = (await api(`/api/v1/television/series/${series.id}/episodes`)).items;
      const inferred = episodes.filter((episode) => kind === "anime" || episode.season === 1);
      assert.deepEqual(
        inferred.map((episode) => (kind === "anime" ? episode.absolute_number : episode.number)),
        kind === "anime" ? [12, 13] : [2, 3, 4],
      );
      const item = inferred[0].versions[0].id;
      assert(
        inferred.every(
          (episode) => episode.versions.length === 1 && episode.versions[0].id === item,
        ),
      );
      const fields = kind === "anime" ? "absolute_episode_numbers" : "episode_numbers";
      const metadata = (
        await db.query(`SELECT metadata,metadata_provenance FROM "${schema}".items WHERE id=$1`, [
          item,
        ])
      ).rows[0];
      assert.deepEqual(metadata.metadata[fields], kind === "anime" ? [12, 13] : [2, 3, 4]);
      assert.equal(metadata.metadata_provenance[fields].source, "file");
      if (kind === "series") {
        assert.equal(episodes[0].season, 0);
        assert.equal(episodes[0].number, 7);
        const special = (
          await db.query(`SELECT metadata_provenance FROM "${schema}".items WHERE id=$1`, [
            episodes[0].versions[0].id,
          ])
        ).rows[0];
        assert.equal(special.metadata_provenance.episode_numbers.source, "nfo");
        const reviews = (await api("/api/v1/television/reviews")).items.filter(
          (review) => review.item.library_id === library.id,
        );
        assert.deepEqual(reviews.map((review) => review.item.title).sort(), [
          "Incomplete numbering",
          "Show.1920x1080",
        ]);
      }
      const session = await api("/api/v1/playback/sessions", "POST", {
        item_id: item,
        capabilities: { containers: ["mkv"], video_codecs: ["h264"], audio_codecs: ["aac"] },
      });
      assert.equal(session.plan.mode, "direct");
      const served = await request(route(session.media_url));
      assert.equal(served.status, 200);
      assert.equal(createHash("sha256").update(served.body).digest("hex"), original);
      outcomes.push({
        kind,
        episodes: inferred.length,
        fileProvenance: true,
        directPlaybackMatchesOriginal: true,
      });
    }
    const nfoLibrary = await api("/api/v1/libraries", "POST", {
      name: "NFO series",
      roots: [{ folder: "/data/nfo-series" }],
    });
    await until(
      async () =>
        (await api("/api/v1/libraries")).find((library) => library.id === nfoLibrary.id)
          ?.scanned_at != null,
    );
    const nfoSeries = (await api(`/api/v1/television/series?library_id=${nfoLibrary.id}`)).items[0];
    const nfoEpisodes = (await api(`/api/v1/television/series/${nfoSeries.id}/episodes`)).items;
    assert.deepEqual(
      nfoEpisodes.map((episode) => [
        episode.season,
        episode.number,
        episode.absolute_number,
        episode.title,
      ]),
      [
        [1, 12, 12, "Last orbit"],
        [2, 1, 13, "First sunrise"],
      ],
    );
    assert.equal(nfoEpisodes[0].versions[0].id, nfoEpisodes[1].versions[0].id);
    assert.equal(nfoEpisodes[0].metadata_provenance.title.source, "nfo");
    assert.equal(nfoEpisodes[0].air_date, "2026-10-01");
    assert.equal(
      (await api(`/api/v1/items?library_id=${nfoLibrary.id}&query=Morning%20alias`)).items.length,
      1,
    );
    assert.equal((await docker("exec", workerName, "id", "-u")).trim(), "1000");
    assert.equal(
      (await docker("inspect", "--format", "{{.HostConfig.ReadonlyRootfs}}", workerName)).trim(),
      "true",
    );
    assert.equal(
      (await docker("exec", workerName, "sha256sum", movieFile)).trim().split(/\s+/)[0],
      original,
    );
    await writeFile(
      path.join(output, "container-episode-filenames.json"),
      JSON.stringify(
        {
          image,
          outcomes,
          explicitNfoWins: true,
          partialNfoAndResolutionsNeedReview: true,
          nonRootReadOnlyRuntime: true,
          originalPreserved: true,
          separateEpisodeNfoMetadata: true,
          crossSeasonAbsoluteAliases: true,
        },
        null,
        2,
      ) + "\n",
    );
    process.stdout.write(
      "Production series/anime filenames, separate episode NFOs and original playback passed.\n",
    );
  },
);
