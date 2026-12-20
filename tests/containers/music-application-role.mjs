import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { containerSectionFolder } from "../support/library-sections.ts";

const root = "/data/media/music";
const track = `${containerSectionFolder(root, "music")}/Track.flac`;

export async function qualifyComposeMusic({ compose, request, database }) {
  const privileges = (
    await database.query(
      "SELECT bool_and(has_table_privilege('foxytail_app','foxytail.' || target,privilege)) access FROM unnest(ARRAY['music_artists','music_releases','music_artist_sources','music_release_sources','music_entity_history']) target CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) privilege",
    )
  ).rows[0];
  assert.equal(privileges.access, true);
  assert.equal(await compose("exec", "-T", "server", "printenv", "DB_USERNAME"), "foxytail_app");
  await compose("exec", "-T", "worker", "mkdir", "-p", containerSectionFolder(root, "music"));
  await compose(
    "exec",
    "-T",
    "worker",
    "ffmpeg",
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=1",
    "-c:a",
    "flac",
    "-metadata",
    "title=Role track",
    "-metadata",
    "artist=Role artist",
    "-metadata",
    "album=Role album",
    track,
  );
  const fingerprint = async () =>
    (await compose("exec", "-T", "worker", "sha256sum", track)).split(" ")[0];
  const original = await fingerprint();
  const api = async (route, method = "GET", body) => {
    const result = await request(route, method, body);
    assert.equal(result.status, 200, `Restricted application role: ${route}`);
    return JSON.parse(result.body);
  };
  const library = await api("/api/v1/libraries", "POST", {
    name: "Role music",
    roots: [{ folder: root }],
  });
  let release;
  const deadline = performance.now() + 30000;
  for (;;) {
    release = (await api(`/api/v1/albums?libraryId=${library.id}`)).items[0];
    if (release?.trackCount === 1) break;
    assert(performance.now() < deadline, "Restricted worker did not index actual music");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const artist = (await api(`/api/v1/artists?libraryId=${library.id}`)).items[0];
  const artistRoute = `/api/v1/music-entities/${artist.id}/metadata?kind=artist`;
  const artistMetadata = await api(artistRoute);
  const artistEdit = await api(artistRoute, "PATCH", {
    revision: artistMetadata.revision,
    overrides: { name: "Role canonical artist" },
  });
  assert.equal(artistEdit.fields.name, "Role canonical artist");
  const route = `/api/v1/music-entities/${release.id}/metadata?kind=release`;
  const metadata = await api(route);
  const edited = await api(route, "PATCH", {
    revision: metadata.revision,
    overrides: { title: "Role edited album", label: "Role label" },
  });
  assert.equal(edited.fields.title, "Role edited album");
  const history = await api(`/api/v1/music-entities/${release.id}/metadata-history?kind=release`);
  assert.equal(history.items.length, 1);
  const restored = await api(
    `/api/v1/music-entities/${release.id}/restore-metadata?kind=release`,
    "POST",
    {
      historyId: history.items[0].id,
      revision: edited.revision,
    },
  );
  assert.equal(restored.fields.title, "Role album");
  assert.deepEqual(restored.overrides, {});
  assert.equal(await fingerprint(), original);
  const result = {
    recordedAt: new Date().toISOString(),
    databaseRole: "foxytail_app",
    newTablePrivileges: true,
    actualProductionFfmpegInput: true,
    actualWorkerScan: true,
    artistEdit: true,
    releaseEdit: true,
    historyRestore: true,
    originalSha256: original,
    originalPreserved: true,
  };
  await writeFile(
    "test-results/music-compose-application-role.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log("Restricted Compose application role music indexing, edits and history passed.");
  return result;
}
