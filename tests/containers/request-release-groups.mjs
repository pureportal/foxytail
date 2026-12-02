import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { containerSectionFolder } from "../support/library-sections.ts";
import { libraryDirectories, withCacheContainers } from "./cache-fixture.mjs";
import { providerCacheSignature } from "../fixtures/provider-cache.ts";

await withCacheContainers(
  async ({ api, request, route, until, db, schema, docker, workerName, image, output }) => {
    const group = randomUUID();
    const editions = [randomUUID(), randomUUID()];
    const title = "Linux catalog album";
    const root = "/data/group-catalog";
    const directory = containerSectionFolder(root, "music");
    await docker("exec", workerName, "mkdir", "-p", ...libraryDirectories(root));
    const track = async (name, edition, position) =>
      docker(
        "exec",
        workerName,
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=3",
        "-c:a",
        "flac",
        "-metadata",
        `TITLE=${name}`,
        "-metadata",
        `ALBUM=${title}`,
        "-metadata",
        "ARTIST=Linux catalog artist",
        "-metadata",
        `MUSICBRAINZ_RELEASEGROUPID=${group}`,
        "-metadata",
        `MUSICBRAINZ_ALBUMID=${edition}`,
        "-metadata",
        `MUSICBRAINZ_TRACKID=${randomUUID()}`,
        "-metadata",
        "DISCNUMBER=1/1",
        "-metadata",
        `TRACKNUMBER=${position}`,
        `${directory}/${name}.flac`,
      );
    await track("a-first", editions[0], "1/2");
    await track("b-second", editions[1], "2/2");
    const library = await api("/api/v1/libraries", "POST", {
      name: title,
      roots: [{ folder: root }],
    });
    const integration = (
      await db.query(
        `INSERT INTO "${schema}".integrations(id,kind,name,base_url,encrypted_secret,options) VALUES(gen_random_uuid(),'musicbrainz','Linux album fixture','https://musicbrainz.org','unused controlled cache',$1) RETURNING id`,
        [{ cache_ttl_seconds: 3600, contact: "fixture@example.invalid" }],
      )
    ).rows[0].id;
    const reference = { entity: "release-group", id: group, locale: "en" };
    await db.query(
      `INSERT INTO "${schema}".provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'release-group',$2,'en',$3,now()+interval '1 hour',$4)`,
      [
        integration,
        group,
        {
          provider: "musicbrainz",
          reference,
          fields: { title },
          external_ids: { "musicbrainz:release-group": { entity: "release-group", id: group } },
          fetched_at: new Date().toISOString(),
          attribution: "MusicBrainz",
        },
        await providerCacheSignature(db, schema, integration),
      ],
    );
    const submitted = await request("/api/v1/requests/from-provider", "POST", {
      integration_id: integration,
      reference,
      kind: "music",
    });
    assert.equal(submitted.status, 202);
    const created = JSON.parse(submitted.body);
    const operation = () => api(`/api/v1/provider-operations/${created.id}`);
    await until(async () => (await operation()).state === "ready");
    const resolved = await operation();
    assert.equal(resolved.result.type, "request");
    const id = resolved.result.request.id;
    const detail = () => api(`/api/v1/requests/${id}`);
    await until(async () => (await detail()).items.length === 1);
    assert.equal((await detail()).request.status, "monitoring");
    await track("b-first", editions[1], "1/2");
    const scan = () => api(`/api/v1/libraries/${library.id}/scan`, "POST");
    await scan();
    await until(async () => (await detail()).request.status === "available");
    assert.equal((await detail()).items.length, 2);
    await docker(
      "exec",
      workerName,
      "mv",
      "--",
      `${directory}/b-first.flac`,
      `${directory}/b-first.hidden`,
    );
    await scan();
    await until(async () => (await detail()).request.reason === "catalog_media_unavailable");
    await docker(
      "exec",
      workerName,
      "mv",
      "--",
      `${directory}/b-first.hidden`,
      `${directory}/b-first.flac`,
    );
    await scan();
    await until(async () => (await detail()).request.status === "available");
    const item = (await detail()).items.find((item) => item.title === "b-first");
    assert(item);
    const playback = await api("/api/v1/playback/sessions", "POST", {
      item_id: item.id,
      capabilities: { containers: ["flac"], video_codecs: [], audio_codecs: ["flac"] },
    });
    assert.equal(playback.plan.mode, "direct");
    const bytes = await request(route(playback.media_url));
    assert.equal(bytes.status, 200);
    const original = (
      await docker("exec", workerName, "sha256sum", `${directory}/b-first.flac`)
    ).split(/\s+/)[0];
    assert.equal(createHash("sha256").update(bytes.body).digest("hex"), original);
    assert.equal(
      (await db.query(`SELECT count(*) FROM "${schema}".acquisitions`)).rows[0].count,
      "0",
    );
    await writeFile(
      path.join(output, "container-request-release-groups.json"),
      JSON.stringify(
        {
          recordedAt: new Date().toISOString(),
          image,
          trustedTls: true,
          separateApiAndWorker: true,
          nonRootReadOnlyRuntime: true,
          configuredPostgresAndRedis: true,
          controlledProviderCache: true,
          editionsNeverMixed: true,
          completeEditionAvailable: true,
          missingFileRecovery: true,
          originalDirectPlayback: true,
          acquisitions: 0,
          importedReceiptRecovery: "Covered by the separate live Rust catalog integration",
        },
        null,
        2,
      ) + "\n",
    );
    console.log(
      "Production Linux release-group matching, edition boundaries, missing-file recovery and original playback passed.",
    );
  },
  { writableMedia: true },
);
