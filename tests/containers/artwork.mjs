import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { containerSectionFolder } from "../support/library-sections.ts";
import { libraryDirectories, withCacheContainers } from "./cache-fixture.mjs";

const movieFolder = containerSectionFolder("/data/movies", "movie");
const seriesFolder = containerSectionFolder("/data/series", "series");
const musicFolder = containerSectionFolder("/data/music", "music");

await withCacheContainers(
  async ({ run, image, schema, output, db, docker, api, request, until, workerName }) => {
    assert.match(run, /^[a-f0-9]{16}$/);
    const original = await docker("exec", workerName, "sha256sum", `${movieFolder}/Film.mkv`);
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
      "256m",
      "--cpus",
      "2",
      "--mount",
      `type=volume,src=foxytail-cache-media-${run},dst=/data`,
      "--entrypoint",
      "sh",
      image,
      "-ec",
      `
mkdir -p ${libraryDirectories("/data/series").join(" ")} '${musicFolder}/East Wind/First Light' '${seriesFolder}/Echoes/Season 01'
cp ${movieFolder}/Film.mkv '${seriesFolder}/Echoes/Season 01/Echoes S01E01.mkv'
printf '%s' '<movie><title>Northpoint</title><year>2024</year></movie>' > ${movieFolder}/movie.nfo
printf '%s' '<tvshow><title>Echoes</title></tvshow>' > ${seriesFolder}/Echoes/tvshow.nfo
printf '%s' '<episodedetails><title>First Orbit</title><season>1</season><episode>1</episode></episodedetails>' > '${seriesFolder}/Echoes/Season 01/Echoes S01E01.nfo'
ffmpeg -hide_banner -loglevel error -f lavfi -i sine=frequency=440:duration=1 -c:a flac -metadata 'artist=East Wind' -metadata 'album_artist=East Wind' -metadata 'album=First Light' -metadata 'title=Opening' '${musicFolder}/East Wind/First Light/Opening.flac'
make_image() {
  ffmpeg -hide_banner -loglevel error -f lavfi -i "color=c=$1:s=768x1152" -frames:v 1 -threads 2 "$2"
}
make_image teal ${movieFolder}/poster.png
make_image blue ${seriesFolder}/Echoes/poster.jpg
make_image red '${seriesFolder}/Echoes/Season 01/Echoes S01E01-poster.jpg'
make_image green '${musicFolder}/East Wind/artist.png'
make_image orange '${musicFolder}/East Wind/First Light/cover.jpg'
`,
    );
    const libraries = {};
    for (const [kind, root] of [
      ["movie", "/data/movies"],
      ["series", "/data/series"],
      ["music", "/data/music"],
    ]) {
      libraries[kind] = (
        await api("/api/v1/libraries", "POST", { name: kind, roots: [{ folder: root }] })
      ).id;
    }
    let movie, series, release, artist, item;
    await until(async () => {
      movie = (await api(`/api/v1/movies?library_id=${libraries.movie}`)).items[0];
      series = (await api(`/api/v1/television/series?library_id=${libraries.series}`)).items[0];
      release = (await api(`/api/v1/music/releases?library_id=${libraries.music}`)).items.find(
        (value) => value.title === "First Light",
      );
      artist = (await api(`/api/v1/music/artists?library_id=${libraries.music}`)).items.find(
        (value) => value.name === "East Wind",
      );
      item = (await api(`/api/v1/items?library_id=${libraries.music}`)).items.find(
        (value) => value.title === "Opening",
      );
      return [movie, series, release, artist, item].every((value) => value?.artwork);
    });
    for (const [kind, entity] of [
      ["movie", movie],
      ["series", series],
      ["release", release],
      ["artist", artist],
      ["item", item],
    ]) {
      assert.equal(entity.artwork.kind, kind);
      assert.equal(entity.artwork.id, entity.id);
      const route = `/api/v1/artwork/${kind}/${entity.id}?fingerprint=${entity.artwork.fingerprint}`;
      const response = await request(route);
      assert.equal(response.status, 200);
      assert.equal(response.headers["cache-control"], "private, no-store");
      assert.equal(response.headers["content-type"], "image/jpeg");
      const bytes = response.body;
      assert(bytes.length <= 512 * 1024);
      assert.deepEqual(bytes.subarray(0, 2), Buffer.from([255, 216]));
      const anonymous = await request(route, "GET", undefined, { Cookie: "" });
      assert.equal(anonymous.status, 401);
    }
    assert.equal(item.artwork.fingerprint, release.artwork.fingerprint);
    assert.notEqual(artist.artwork.fingerprint, release.artwork.fingerprint);
    const episodes = await api(`/api/v1/television/series/${series.id}/episodes`);
    assert.notEqual(episodes.items[0].versions[0].artwork.fingerprint, series.artwork.fingerprint);
    const apiName = `foxytail-cache-api-${run}`;
    for (const [name, writable] of [
      [apiName, false],
      [workerName, true],
    ]) {
      const mounts = JSON.parse(await docker("inspect", "--format", "{{json .Mounts}}", name));
      const artwork = mounts.find((mount) => mount.Destination === "/data/artwork");
      assert.equal(artwork?.RW, writable);
      await docker(
        "exec",
        name,
        "sh",
        "-c",
        writable ? "test -w /data/artwork" : "test ! -w /data/artwork",
      );
    }
    const accounting = (
      await db.query(
        `SELECT used_bytes::text AS charged,(SELECT coalesce(sum(bytes),0)::text FROM "${schema}".artwork_blobs) AS actual FROM "${schema}".artwork_storage WHERE id`,
      )
    ).rows[0];
    assert.equal(accounting.charged, accounting.actual);
    assert(BigInt(accounting.charged) > 0n);
    assert.equal(
      await docker("exec", workerName, "sha256sum", `${movieFolder}/Film.mkv`),
      original,
    );
    await writeFile(
      path.join(output, `container-artwork-${run}.json`),
      JSON.stringify(
        {
          image,
          schema,
          trustedTls: true,
          resourceKinds: ["item", "movie", "series", "release", "artist"],
          jpegAndPngSources: true,
          apiArtworkReadOnly: true,
          workerArtworkWritable: true,
          boundedNormalizedJpeg: true,
          privateNoStore: true,
          anonymousDenied: true,
          distinctSeriesAndArtistArtwork: true,
          accountingMatches: true,
          originalsPreserved: true,
        },
        null,
        2,
      ) + "\n",
    );
  },
);
console.log("Container artwork verification passed.");
