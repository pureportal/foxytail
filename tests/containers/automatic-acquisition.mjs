import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { withCacheContainers } from "./cache-fixture.mjs";

await withCacheContainers(
  async ({
    run,
    image,
    schema,
    output,
    db,
    docker,
    hostPath,
    api,
    request,
    until,
    route,
    apiName,
    workerName,
  }) => {
    const network = `foxytail-automatic-${run}`,
      boundary = `foxytail-automatic-boundary-${run}`;
    const secret = randomUUID();
    const previousEnvironment = {
      FOXYTAIL_AUTOMATIC_TEST_KEY: process.env.FOXYTAIL_AUTOMATIC_TEST_KEY,
      WSLENV: process.env.WSLENV,
    };
    const pythonImage =
      "lscr.io/linuxserver/sabnzbd@sha256:382f9bd4e3f6df2abf7bcc92edada0c5bd4d4ff26eb5416f257ac54989464fa1";
    let networkCreated = false,
      containerCreated = false;
    const attached = [];
    const errors = [];
    try {
      await docker("network", "create", "--internal", network);
      networkCreated = true;
      for (const name of [apiName, workerName]) {
        const routes = await docker("exec", name, "cat", "/proc/net/route");
        const gateway = routes
          .split("\n")
          .map((line) => line.trim().split(/\s+/))
          .find((route) => route[1] === "00000000");
        assert(gateway, "External gateway missing before fixture network attachment");
        await docker("network", "connect", "--gw-priority", "-1", network, name);
        attached.push(name);
        const connected = await docker("exec", name, "cat", "/proc/net/route");
        const current = connected
          .split("\n")
          .map((line) => line.trim().split(/\s+/))
          .find((route) => route[1] === "00000000");
        assert.equal(
          current?.[2],
          gateway[2],
          "Fixture network replaced the development-service gateway",
        );
      }
      process.env.FOXYTAIL_AUTOMATIC_TEST_KEY = secret;
      if (process.env.FOXYTAIL_TEST_DOCKER_DISTRIBUTION)
        process.env.WSLENV = [process.env.WSLENV, "FOXYTAIL_AUTOMATIC_TEST_KEY"]
          .filter(Boolean)
          .join(":");
      await docker(
        "run",
        "--detach",
        "--name",
        boundary,
        "--user",
        "1000:1000",
        "--read-only",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges:true",
        "--memory",
        "128m",
        "--cpus",
        "1",
        "--network",
        network,
        "--network-alias",
        "automatic-boundary",
        "--env",
        "FOXYTAIL_AUTOMATIC_TEST_KEY",
        "--env",
        "PYTHONDONTWRITEBYTECODE=1",
        "--mount",
        `type=volume,src=foxytail-cache-media-${run},dst=/data`,
        "--mount",
        `type=bind,src=${await hostPath("tests/fixtures/automatic-boundary.py")},dst=/fixture/boundary.py,readonly`,
        "--mount",
        `type=bind,src=${await hostPath("crates/server/tests/fixtures/valid.nzb")},dst=/fixture/download.nzb,readonly`,
        "--entrypoint",
        "python3",
        pythonImage,
        "/fixture/boundary.py",
      );
      containerCreated = true;
      const state = async () =>
        JSON.parse(
          await docker(
            "exec",
            boundary,
            "python3",
            "-c",
            "import json,os,urllib.request; print(json.dumps(json.load(urllib.request.urlopen('http://127.0.0.1:8080/state?apikey='+os.environ['FOXYTAIL_AUTOMATIC_TEST_KEY']))))",
          ),
        );
      await until(async () => {
        try {
          return (await state()).submissions === 0;
        } catch (error) {
          if (!(error instanceof Error)) throw error;
          return false;
        }
      });
      await docker("exec", workerName, "mkdir", "-p", "/data/automatic-library", "/data/incoming");
      const library = await api("/api/v1/libraries", "POST", {
        name: "Automatic Linux destination",
        managed: true,
        folders: [{ kind: "movie", path: "/data/automatic-library" }],
      });
      const indexer = await api("/api/v1/integrations", "POST", {
        name: "Automatic Linux indexer",
        kind: "newznab",
        base_url: "http://automatic-boundary:8080/indexer",
        secret,
      });
      const downloader = await api("/api/v1/integrations", "POST", {
        name: "Automatic Linux downloader",
        kind: "sabnzbd",
        base_url: "http://automatic-boundary:8080/sab",
        secret,
        options: { download_path: { remote_root: "/downloads", local_root: "/data/incoming" } },
      });
      const mediaRequest = await api("/api/v1/requests", "POST", {
        kind: "movie",
        title: "Automatic Linux movie",
      });
      const metadata = {
        provider: "tmdb",
        reference: { entity: "movie", id: "12345", locale: "en-US" },
        fields: { title: "Automatic Linux movie" },
        external_ids: {
          "imdb:movie": { entity: "movie", id: "tt0012345" },
          "tmdb:movie": { entity: "movie", id: "12345" },
        },
        fetched_at: new Date().toISOString(),
        attribution: "TMDB fixture",
      };
      await db.query(`UPDATE "${schema}".requests SET source_metadata=$2 WHERE id=$1`, [
        mediaRequest.id,
        metadata,
      ]);
      const saved = await api(`/api/v1/requests/${mediaRequest.id}/search-monitor`, "PUT", {
        generation: null,
        indexer_id: indexer.id,
        policy: { format: "video1080p" },
        enabled: true,
        interval_seconds: 300,
        automatic: { downloader_id: downloader.id, library_id: library.id, category: "" },
      });
      assert.match(saved.generation, /^[a-f0-9-]{36}$/);
      await until(
        async () =>
          (await api(`/api/v1/requests/${mediaRequest.id}`)).request.status === "available",
      );
      assert.deepEqual(await state(), { searches: 1, grabs: 1, submissions: 1 });
      const detail = await api(`/api/v1/requests/${mediaRequest.id}`);
      assert.equal(detail.items.length, 1);
      const file = (
        await db.query(
          `SELECT f.path,f.fingerprint FROM "${schema}".media_files f JOIN "${schema}".items i ON i.id=f.item_id WHERE i.library_id=$1 AND f.available`,
          [library.id],
        )
      ).rows;
      assert.equal(file.length, 1);
      assert(file[0].path.startsWith("/data/automatic-library/"));
      const original = (
        await docker("exec", workerName, "sha256sum", "/data/movies/Film.mkv")
      ).split(/\s+/)[0];
      assert.equal(
        (await docker("exec", workerName, "sha256sum", file[0].path)).split(/\s+/)[0],
        original,
      );
      const playback = await api("/api/v1/playback/sessions", "POST", {
        item_id: detail.items[0].id,
        capabilities: { containers: ["mkv"], video_codecs: ["h264"], audio_codecs: ["aac"] },
      });
      assert.equal(playback.plan.mode, "direct");
      const media = await request(route(playback.media_url));
      assert.equal(media.status, 200);
      assert.equal(createHash("sha256").update(media.body).digest("hex"), original);
      assert.equal(
        (await request(`/api/v1/requests/${mediaRequest.id}/automatic-acquisition`, "DELETE"))
          .status,
        204,
      );
      assert.equal(
        (await api(`/api/v1/requests/${mediaRequest.id}`)).request.automatic_acquisition,
        false,
      );
      const selection = await db.query(
        `SELECT state FROM "${schema}".automatic_acquisitions WHERE request_id=$1`,
        [mediaRequest.id],
      );
      assert.deepEqual(selection.rows, [{ state: "dispatched" }]);
      await writeFile(
        path.join(output, "container-automatic-acquisition.json"),
        JSON.stringify(
          {
            recordedAt: new Date().toISOString(),
            image,
            controlledBoundaries: true,
            localHttpForControlledBoundaries: true,
            trustedTls: true,
            separateApiAndWorker: true,
            networkGatewayPreserved: true,
            nonRootReadOnlyRuntime: true,
            automaticSearchSelection: true,
            verifiedNfoImport: true,
            originalBytesPreserved: true,
            originalPlayback: true,
            disableAutomaticPolicy: true,
            counts: await state(),
          },
          null,
          2,
        ) + "\n",
      );
    } catch (error) {
      errors.push(error);
    } finally {
      for (const [name, value] of Object.entries(previousEnvironment)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      const cleanup = [];
      if (containerCreated)
        try {
          await docker("rm", "--force", "--volumes", boundary);
        } catch (error) {
          cleanup.push(error);
        }
      for (const name of attached.reverse())
        try {
          await docker("network", "disconnect", "--force", network, name);
        } catch (error) {
          cleanup.push(error);
        }
      if (networkCreated)
        try {
          await docker("network", "rm", network);
        } catch (error) {
          cleanup.push(error);
        }
      errors.push(...cleanup);
    }
    if (errors.length)
      throw new AggregateError(errors, "Automatic acquisition container verification failed");
  },
  { allowLocalHttp: true, managedImports: true },
);
