import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

export async function verifyDownloadSubmissions({ api, request, db, schema, until }) {
  const scope = `foxytail:${schema}:Control`;
  const nzb = await readFile(
    new URL("../../crates/server/tests/fixtures/valid.nzb", import.meta.url),
    "utf8",
  );
  let expired;
  await db.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [scope]);
  try {
    await api("/api/v1/settings/downloader", "PUT", {
      host: "127.0.0.1",
      port: 9,
      username: "fixture",
      password: randomUUID(),
      connections: 1,
      tls: false,
      vpn: "none",
    });
    const submit = async () => {
      const mediaRequest = await api("/api/v1/requests", "POST", {
        kind: "music",
        title: `Container submission ${randomUUID()}`,
      });
      const response = await request("/api/v1/downloads/control", "POST", {
        action: "submit",
        requestId: mediaRequest.id,
        nzb,
      });
      assert.equal(response.status, 200);
      const started = JSON.parse(response.body);
      assert.match(started.acquisitionId, /^[a-f0-9-]{36}$/);
      const saved = await db.query(
        `SELECT s.encrypted_nzb,j.payload FROM "${schema}".download_submissions s JOIN "${schema}".jobs j ON j.idempotency_key='download_submit:'||s.acquisition_id::text WHERE s.acquisition_id=$1`,
        [started.acquisitionId],
      );
      assert.equal(saved.rowCount, 1);
      assert(!saved.rows[0].encrypted_nzb.includes("<nzb"));
      assert.deepEqual(saved.rows[0].payload, { acquisition_id: started.acquisitionId });
      const detail = await api(`/api/v1/requests/${mediaRequest.id}`);
      assert.equal(detail.request.status, "selected");
      return { acquisition: started.acquisitionId, request: mediaRequest.id };
    };
    const cancelled = await submit();
    const queue = await api("/api/v1/downloads");
    assert(queue.submissions.some((row) => row.acquisitionId === cancelled.acquisition));
    assert.equal(
      (await request(`/api/v1/acquisitions/${cancelled.acquisition}/submission`, "DELETE")).status,
      204,
    );
    assert.equal(
      (await api(`/api/v1/acquisitions/${cancelled.acquisition}/submission`)).status,
      "cancelled",
    );
    assert.equal((await api(`/api/v1/requests/${cancelled.request}`)).request.status, "monitoring");
    expired = await submit();
    await db.query(
      `UPDATE "${schema}".download_submissions SET expires_at=now()-interval '1 second' WHERE acquisition_id=$1`,
      [expired.acquisition],
    );
  } finally {
    await db.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [scope]);
  }
  await until(async () => {
    const status = await api(`/api/v1/acquisitions/${expired.acquisition}/submission`);
    return status.status === "needs_attention" && status.errorCode === "submission_expired";
  });
  const remaining = await db.query(
    `SELECT count(*)::int total FROM "${schema}".download_submissions`,
  );
  assert.equal(remaining.rows[0].total, 0);
  return {
    encryptedDownloadQueue: true,
    offlineDownloadQueue: true,
    queuedDownloadCancellation: true,
    queuedDownloadExpiry: true,
  };
}
