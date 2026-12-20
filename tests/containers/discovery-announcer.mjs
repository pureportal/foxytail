import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function verifyDiscoveryAnnouncer({ docker, launch, database, openDatabase, schema }) {
  assert.match(schema, /^[a-z][a-z0-9_]{0,62}$/);
  const prefix = `foxytail-discovery-${randomUUID()}`;
  const owned = [];
  const errors = [];
  let qualification;
  try {
    const untrusted = `${prefix}-untrusted`;
    owned.push(untrusted);
    let rejected;
    try {
      await launch(untrusted, false);
    } catch (error) {
      rejected = error;
    }
    assert(
      rejected && /UnknownIssuer/i.test(String(rejected.stderr) + String(rejected.stdout)),
      "The announcer must reject the untrusted fixture CA",
    );
    assert.equal(JSON.parse(await docker("inspect", untrusted))[0].State.ExitCode, 1);
    await docker("rm", untrusted);
    owned.pop();

    const announcer = `${prefix}-trusted`;
    owned.push(announcer);
    await launch(announcer, true);
    const ready = performance.now() + 15000;
    for (;;) {
      const [running] = JSON.parse(await docker("inspect", announcer));
      assert.equal(running.State.Running, true);
      if ((await docker("logs", announcer)).includes("LAN discovery enabled")) break;
      assert(performance.now() < ready, "The container announcer did not become ready");
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const [inspection] = JSON.parse(await docker("inspect", announcer));
    assert.equal(inspection.Config.User, "1000:1000");
    assert.equal(inspection.HostConfig.NetworkMode, "host");
    assert.equal(inspection.HostConfig.ReadonlyRootfs, true);
    assert(inspection.HostConfig.CapDrop.includes("ALL"));
    assert(
      inspection.HostConfig.SecurityOpt.some((value) => value.startsWith("no-new-privileges")),
    );
    assert(!inspection.Config.Env.some((value) => /^(DB_|REDIS_|MEDIA_MASTER_KEY)/.test(value)));
    assert(
      inspection.Mounts.every(
        (mount) =>
          !mount.Destination.startsWith("/data") && !mount.Destination.startsWith("/run/secrets"),
      ),
    );
    const hold = await openDatabase();
    try {
      await hold.query("BEGIN");
      const pid = (await hold.query("SELECT pg_backend_pid() pid")).rows[0].pid;
      await hold.query(`LOCK TABLE "${schema}".pairing_policy IN ACCESS EXCLUSIVE MODE`);
      const deadline = performance.now() + 70000;
      for (;;) {
        const waiting = (
          await database.query(
            "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)) AND query='SELECT enabled FROM get_pairing_policy WHERE id') waiting",
            [pid],
          )
        ).rows[0].waiting;
        if (waiting) break;
        assert(performance.now() < deadline, "The announcer did not reverify its descriptor");
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      await docker("stop", "--time", "5", announcer);
      const [stopped] = JSON.parse(await docker("inspect", announcer));
      assert.equal(
        stopped.State.ExitCode,
        0,
        "SIGTERM must interrupt a pending HTTPS verification",
      );
      assert.equal(stopped.State.OOMKilled, false);
    } finally {
      try {
        await hold.query("ROLLBACK");
      } finally {
        await hold.end();
      }
    }
    await docker("rm", announcer);
    owned.pop();
    qualification = {
      actualApiDescriptor: true,
      rejectedUntrustedCa: true,
      trustedTls: true,
      nonRoot: true,
      readOnly: true,
      noAddedCapabilities: true,
      noDatabaseOrRedisCredentials: true,
      noMediaOrSecretMounts: true,
      hostNetworkingOnlyForAnnouncer: true,
      pendingVerificationInterruptedBySigterm: true,
      multicastReceptionOrCrossLanQualified: false,
    };
  } catch (error) {
    errors.push(error);
  } finally {
    for (const container of owned.reverse()) {
      try {
        await docker("rm", "--force", container);
      } catch (error) {
        errors.push(error);
      }
    }
  }
  if (errors.length) throw new AggregateError(errors, "Discovery announcer verification failed");
  return qualification;
}
