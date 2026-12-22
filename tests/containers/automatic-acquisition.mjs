import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { libraryDirectories, withCacheContainers } from "./cache-fixture.mjs";

await withCacheContainers(
  async ({ run, image, schema, output, db, docker, hostPath, api, until, apiName, workerName }) => {
    const network = `foxytail-automatic-${run}`,
      boundary = `foxytail-automatic-boundary-${run}`;
    const secret = randomUUID();
    const previousEnvironment = {
      FOXYTAIL_AUTOMATIC_TEST_KEY: process.env.FOXYTAIL_AUTOMATIC_TEST_KEY,
      WSLENV: process.env.WSLENV,
    };
    const pythonImage =
      "python:3.13-alpine@sha256:2dafa4c95926379dcc636436837cce19e084c7c42cf65f141e011529febca06e";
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
          return (await state()).searches === 0;
        } catch (error) {
          if (!(error instanceof Error)) throw error;
          return false;
        }
      });
      await docker(
        "exec",
        workerName,
        "mkdir",
        "-p",
        ...libraryDirectories("/data/automatic-library"),
      );
      await api("/api/v1/libraries", "POST", {
        name: "Automatic Linux destination",
        roots: [{ folder: "/data/automatic-library" }],
      });
      await api("/api/v1/integrations", "POST", {
        name: "Automatic Linux indexer",
        kind: "newznab",
        base_url: "http://automatic-boundary:8080/indexer",
        secret,
      });
      await api("/api/v1/settings/downloader", "PUT", {
        host: "127.0.0.1",
        port: 9,
        username: "fixture",
        password: secret,
        connections: 1,
        tls: false,
        vpn: "none",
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
        enabled: true,
        interval_seconds: 300,
        automatic: true,
      });
      assert.match(saved.generation, /^[a-f0-9-]{36}$/);
      const dispatched = async () =>
        (
          await db.query(
            `SELECT state FROM "${schema}".automatic_acquisitions WHERE request_id=$1`,
            [mediaRequest.id],
          )
        ).rows;
      await until(async () => (await dispatched())[0]?.state === "dispatched");
      assert.deepEqual(await state(), { searches: 1, grabs: 1 });
      const submission = await db.query(
        `SELECT count(*)::int total FROM "${schema}".acquisitions WHERE request_id=$1`,
        [mediaRequest.id],
      );
      assert.equal(submission.rows[0].total, 1);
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
            builtInDownloaderDispatch: true,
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
  { allowLocalHttp: true, writableMedia: true },
);
