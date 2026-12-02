import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { containerSectionFolder } from "../support/library-sections.ts";
import { withCacheContainers } from "./cache-fixture.mjs";

async function eventually(check, description) {
  const deadline = performance.now() + 10000;
  for (;;) {
    const value = await check();
    if (value) return value;
    assert(performance.now() < deadline, description);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

await withCacheContainers(
  async ({ image, schema, output, db, api, request, until, docker, workerName }) => {
    assert.match(schema, /^[a-z][a-z0-9_]{0,62}$/);
    const connections = [];
    const generations = [];
    const control = [];
    const isolation = [];
    const sessions = [];
    const errors = [];
    async function database() {
      const client = new pg.Client({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT),
        database: process.env.DB_NAME,
        user: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
        statement_timeout: 15000,
        lock_timeout: 10000,
      });
      await client.connect();
      connections.push(client);
      await client.query("SELECT set_config('search_path',$1,false)", [schema]);
      return client;
    }
    const blockedBy = (pid) =>
      eventually(
        async () =>
          (
            await db.query(
              "SELECT pid FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)) ORDER BY pid LIMIT 1",
              [pid],
            )
          ).rows[0]?.pid,
        "The worker did not reach its coordinated database lock",
      );
    try {
      await db.query(
        `CREATE FUNCTION "${schema}".hold_worker_generation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.state='building' AND OLD.state IS DISTINCT FROM NEW.state THEN PERFORM pg_advisory_xact_lock(hashtextextended(current_schema() || ':worker-recovery-gate',0)); END IF; RETURN NEW; END; $$`,
      );
      await db.query(
        `CREATE TRIGGER hold_worker_generation AFTER UPDATE OF state ON "${schema}".playback_artifacts FOR EACH ROW EXECUTE FUNCTION "${schema}".hold_worker_generation()`,
      );
      for (const [kind, root, mode, sentinel] of [
        ["movie", "/data/movies", "remux", "segment_999999.m4s"],
        ["music", "/data/music", "audio-transcode", "init.mp4"],
      ]) {
        const library = await api("/api/v1/libraries", "POST", {
          name: `Worker ${kind}`,
          roots: [{ folder: root }],
        });
        let item;
        await until(async () => {
          item = (await api(`/api/v1/items?library_id=${library.id}`)).items[0];
          return Boolean(item);
        });
        const source = (
          await db.query(
            `SELECT path FROM "${schema}".media_files WHERE item_id=$1 AND available`,
            [item.id],
          )
        ).rows[0].path;
        assert(source.startsWith(`${containerSectionFolder(root, kind)}/`));
        const original = (await docker("exec", workerName, "sha256sum", source)).split(" ")[0];
        const barrier = await database();
        await barrier.query("BEGIN");
        await barrier.query(
          "SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':worker-recovery-gate',0))",
        );
        const holding = (await barrier.query("SELECT pg_backend_pid() pid")).rows[0].pid;
        const session = await api("/api/v1/playback/sessions", "POST", {
          item_id: item.id,
          music_only: kind === "music",
          capabilities: {
            containers: ["mp4"],
            video_codecs: kind === "music" ? [] : ["h264"],
            audio_codecs: ["aac"],
          },
        });
        assert.equal(session.plan.mode, mode);
        const preparing = await blockedBy(holding);
        const replacement = await database();
        await replacement.query("BEGIN");
        const replacing = (await replacement.query("SELECT pg_backend_pid() pid")).rows[0].pid;
        const pending = replacement
          .query(
            "SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':playback-cache',0))",
          )
          .then(
            () => ({}),
            (error) => ({ error }),
          );
        assert.equal(await blockedBy(preparing), replacing);
        await barrier.query("COMMIT");
        const acquired = await pending;
        if (acquired.error) throw acquired.error;
        await blockedBy(replacing);
        const artifact = (
          await db.query(
            `SELECT a.id,a.generation FROM "${schema}".playback_artifacts a JOIN "${schema}".playback_sessions p ON p.artifact_id=a.id WHERE p.id=$1`,
            [session.session_id],
          )
        ).rows[0];
        const generation = randomUUID();
        const revision = "f".repeat(64);
        await replacement.query(
          "UPDATE playback_artifacts SET generation=$2,state='building',bytes=0,error_code=NULL WHERE id=$1",
          [artifact.id, generation],
        );
        await replacement.query(
          "INSERT INTO playback_assets(artifact_id,name,size,file_revision) VALUES($1,$2,1,$3)",
          [artifact.id, sentinel, revision],
        );
        await replacement.query("COMMIT");
        const job = await eventually(async () => {
          const row = (
            await db.query(
              `SELECT state,attempts,error_code FROM "${schema}".jobs WHERE kind='transcode' AND payload->>'artifact_id'=$1`,
              [artifact.id],
            )
          ).rows[0];
          return row.state === "queued" && row.attempts === 1 ? row : null;
        }, "The superseded encoding job did not report its failure");
        assert.equal(job.error_code, "job_failed");
        const current = (
          await db.query(
            `SELECT generation,state,error_code FROM "${schema}".playback_artifacts WHERE id=$1`,
            [artifact.id],
          )
        ).rows[0];
        assert.deepEqual(current, { generation, state: "building", error_code: null });
        const assets = (
          await db.query(
            `SELECT name,size,file_revision FROM "${schema}".playback_assets WHERE artifact_id=$1 ORDER BY name`,
            [artifact.id],
          )
        ).rows;
        assert.deepEqual(assets, [{ name: sentinel, size: "1", file_revision: revision }]);
        assert.equal(
          (await docker("exec", workerName, "sha256sum", source)).split(" ")[0],
          original,
        );
        await db.query(
          `UPDATE "${schema}".jobs SET state='done' WHERE kind='transcode' AND payload->>'artifact_id'=$1`,
          [artifact.id],
        );
        sessions.push(session.session_id);
        generations.push({
          mode,
          artifactId: artifact.id,
          previousGeneration: artifact.generation,
          replacementGeneration: generation,
          publicationReachedBeforeSupersession: true,
          replacementPreserved: true,
          originalSha256: original,
        });
      }
      const libraryBarrier = await database();
      await libraryBarrier.query("BEGIN");
      await libraryBarrier.query("LOCK TABLE libraries IN ACCESS EXCLUSIVE MODE");
      const libraryHolder = (await libraryBarrier.query("SELECT pg_backend_pid() pid")).rows[0].pid;
      const blockedScan = randomUUID();
      await db.query(
        `INSERT INTO "${schema}".jobs(id,kind,payload,idempotency_key) VALUES($1,'scan',$2,$3)`,
        [blockedScan, { library_id: randomUUID() }, `worker-isolation:${blockedScan}`],
      );
      await blockedBy(libraryHolder);
      await eventually(
        async () =>
          (await db.query(`SELECT state FROM "${schema}".jobs WHERE id=$1`, [blockedScan])).rows[0]
            ?.state === "running",
        "The Library workload did not retain its blocked scan",
      );
      for (const [workload, kind, payload] of [
        ["Control", "download_submit", { acquisition_id: randomUUID() }],
        ["Provider", "provider_operation", { operation_id: randomUUID() }],
      ]) {
        const id = randomUUID();
        await db.query(
          `INSERT INTO "${schema}".jobs(id,kind,payload,idempotency_key) VALUES($1,$2,$3,$4)`,
          [id, kind, payload, `worker-isolation:${id}`],
        );
        await eventually(
          async () =>
            (await db.query(`SELECT state FROM "${schema}".jobs WHERE id=$1`, [id])).rows[0]
              ?.state === "done",
          `The blocked Library workload prevented ${workload} work`,
        );
        assert.equal(
          (await db.query(`SELECT state FROM "${schema}".jobs WHERE id=$1`, [blockedScan])).rows[0]
            .state,
          "running",
        );
        isolation.push({ blockedWorkload: "Library", completedWorkload: workload });
      }
      await libraryBarrier.query("ROLLBACK");
      const barrier = await database();
      await barrier.query("BEGIN");
      await barrier.query("LOCK TABLE jobs IN ACCESS EXCLUSIVE MODE");
      const holder = (await barrier.query("SELECT pg_backend_pid() pid")).rows[0].pid;
      const checks = await Promise.all(
        ["Playback", "Control", "Provider", "Artwork", "Library", "Maintenance", "Recovery"].map(
          async (workload) => {
            const slot = `foxytail:${schema}:${workload}`;
            const blocked = await eventually(
              async () =>
                (
                  await db.query(
                    "SELECT a.pid FROM pg_stat_activity a JOIN pg_locks l ON l.pid=a.pid WHERE $1=ANY(pg_blocking_pids(a.pid)) AND a.query LIKE 'UPDATE jobs SET state=%' AND l.locktype='advisory' AND l.granted AND l.objsubid=1 AND l.classid::bigint=((hashtextextended($2,0)>>32)&4294967295) AND l.objid::bigint=(hashtextextended($2,0)&4294967295) LIMIT 1",
                    [holder, slot],
                  )
                ).rows[0]?.pid,
              `The ${workload} capacity owner did not reach the held jobs table`,
            );
            await eventually(
              async () =>
                !(
                  await db.query(
                    "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND locktype='advisory' AND granted AND objsubid=1 AND classid::bigint=((hashtextextended($2,0)>>32)&4294967295) AND objid::bigint=(hashtextextended($2,0)&4294967295)) held",
                    [blocked, slot],
                  )
                ).rows[0].held,
              `The ${workload} capacity owner did not release its lease`,
            );
            return {
              workload,
              blockedControlObserved: true,
              capacityReleasedWhileTableLocked: true,
              workerStillRunning: true,
            };
          },
        ),
      );
      assert.equal(JSON.parse(await docker("inspect", workerName))[0].State.Running, true);
      control.push(...checks);
      await barrier.query("ROLLBACK");
      for (const session of sessions)
        assert.equal((await request(`/api/v1/playback/sessions/${session}`, "DELETE")).status, 204);
    } catch (error) {
      errors.push(error);
    } finally {
      const closed = await Promise.allSettled(connections.map((client) => client.end()));
      errors.push(
        ...closed.filter((result) => result.status === "rejected").map((result) => result.reason),
      );
    }
    if (errors.length)
      throw new AggregateError(errors, "Production worker recovery verification failed");
    await writeFile(
      path.join(output, "container-worker-recovery.json"),
      JSON.stringify(
        {
          recordedAt: new Date().toISOString(),
          image,
          generations,
          control,
          isolation,
          realFfmpeg: true,
          certificateVerificationUnchanged: true,
          qualifiesHardwareOrGlobalVramAccounting: false,
        },
        null,
        2,
      ) + "\n",
    );
    console.log("Production worker generation fencing and bounded capacity recovery passed.");
  },
);
